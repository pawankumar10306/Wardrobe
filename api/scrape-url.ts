import dns from 'node:dns/promises';
import net from 'node:net';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { verifyAppKey, handleCorsAndMethod } from './_auth.js';

const KNOWN_COLORS = [
  'dark blue',
  'dark-blue',
  'light blue',
  'sky blue',
  'off white',
  'off-white',
  'navy blue',
  'charcoal',
  'navy',
  'olive',
  'beige',
  'cream',
  'maroon',
  'burgundy',
  'black',
  'white',
  'grey',
  'gray',
  'khaki',
  'tan',
  'brown',
  'indigo',
  'blue',
  'green',
  'sage',
  'rust',
  'mustard',
  'red',
  'pink',
  'purple',
  'teal',
  'yellow',
  'orange',
];

const KNOWN_FITS = [
  'slim tapered',
  'slim_tapered',
  'low rise',
  'low-rise',
  'mid rise',
  'mid-rise',
  'high rise',
  'high-rise',
  'oversized',
  'longline',
  'pleated',
  'straight',
  'relaxed',
  'skinny',
  'tapered',
  'baggy',
  'slim',
  'regular',
];

// Brand names that contain color words (so "Red Tape" isn't tagged as color "red")
const BRAND_COLOR_FALSE_POSITIVES = [
  /\bred\s+tape\b/gi,
  /\bred\s+chief\b/gi,
  /\bblack\s+berrys?\b/gi,
  /\bwhite\s+house\b/gi,
  /\bgreen\s+apple\b/gi,
  /\bblue\s+saint\b/gi,
  /\bblue\s+buddha\b/gi,
  /\bpink\s+mint\b/gi,
];

const PRIVACY_QUERY_PARAMS = new Set([
  'orderid',
  'orderdate',
  'delivereddate',
  'itemid',
  'orderstatusname',
  'sellerpartnerid',
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'gclid',
  'fbclid',
]);

function isBlockedHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (lower === 'localhost' || lower.endsWith('.local')) return true;
  if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(lower)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(lower)) return true;
  if (lower === '::1' || lower.startsWith('[fc') || lower.startsWith('[fd')) return true;
  return false;
}

/** Checks a literal IP address (already resolved via DNS) against private/loopback/link-local ranges. */
function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    const [a, b] = parts;
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    return (
      a === 127 ||
      a === 10 ||
      a === 0 ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31)
    );
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    // Handle IPv4-mapped IPv6 addresses (e.g. ::ffff:127.0.0.1 or ::ffff:169.254.169.254)
    if (lower.startsWith('::ffff:')) {
      return isPrivateIp(lower.slice(7));
    }
    return lower === '::1' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80');
  }
  // Unparseable address — fail closed.
  return true;
}

/**
 * Resolves `hostname` and rejects if the literal hostname OR any resolved IP is private/loopback/
 * link-local. Prevents DNS-rebinding SSRF where a public domain's A/AAAA record points internally.
 */
async function assertSafeHost(hostname: string): Promise<void> {
  if (isBlockedHost(hostname)) {
    throw new Error('Blocked host.');
  }
  const records = await dns.lookup(hostname, { all: true });
  if (records.length === 0 || records.some((r) => isPrivateIp(r.address))) {
    throw new Error('Host resolves to a private or unreachable address.');
  }
}

/**
 * Fetches with redirects followed manually so every hop's destination host is re-validated
 * against `assertSafeHost` before being requested (a remote server can otherwise 30x an
 * initially-safe host to an internal address and bypass the SSRF guard).
 */
async function safeFetch(url: string, init: RequestInit, maxRedirects = 3): Promise<Response> {
  let current = new URL(url);
  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (!['http:', 'https:'].includes(current.protocol)) {
      throw new Error('Disallowed redirect protocol.');
    }
    await assertSafeHost(current.hostname);
    const res = await fetch(current.toString(), { ...init, redirect: 'manual' });
    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      current = new URL(location, current);
      continue;
    }
    return res;
  }
  throw new Error('Too many redirects.');
}

const MAX_HTML_BYTES = 2 * 1024 * 1024; // 2 MB cap — the meta/JSON-LD tags we parse live near the top of <head>

/** Reads a response body up to `maxBytes`, cancelling the stream once the cap is hit instead
 *  of buffering an arbitrarily large page in memory. */
async function readTextCapped(response: Response, maxBytes: number): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return response.text();

  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      received += value.byteLength;
      if (received >= maxBytes) {
        await reader.cancel().catch(() => {});
        break;
      }
    }
  }

  const combined = new Uint8Array(Math.min(received, maxBytes));
  let offset = 0;
  for (const chunk of chunks) {
    const remaining = combined.length - offset;
    if (remaining <= 0) break;
    combined.set(chunk.subarray(0, remaining), offset);
    offset += Math.min(chunk.length, remaining);
  }
  return new TextDecoder('utf-8').decode(combined);
}

function getMetaContent(html: string, key: string): string | null {
  const patterns = [
    new RegExp(`<meta[^>]+(?:property|name)=["']${key}["'][^>]+content=["']([^"']+)["']`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${key}["']`, 'i'),
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (m?.[1]) return m[1].trim();
  }
  return null;
}

function extractBalancedJsonObject(source: string, marker: string): Record<string, unknown> | null {
  const idx = source.indexOf(marker);
  if (idx === -1) return null;
  const start = source.indexOf('{', idx + marker.length);
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < source.length && i < start + 600_000; i++) {
    const ch = source[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(source.slice(start, i + 1)) as Record<string, unknown>;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function extractJsonLdProduct(html: string): Record<string, unknown> | null {
  const isProductType = (val: unknown): boolean => {
    if (typeof val === 'string') return val === 'Product' || val === 'ProductGroup';
    if (Array.isArray(val)) return val.some((t) => t === 'Product' || t === 'ProductGroup');
    return false;
  };
  const scriptRe = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  while ((match = scriptRe.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(match[1].trim()) as unknown;
      const list = Array.isArray(parsed) ? parsed : [parsed];
      for (const entry of list) {
        if (entry && typeof entry === 'object') {
          const obj = entry as Record<string, unknown>;
          if (isProductType(obj['@type'])) return obj;
          if (Array.isArray(obj['@graph'])) {
            const product = obj['@graph'].find(
              (g) => g && typeof g === 'object' && isProductType((g as Record<string, unknown>)['@type'])
            );
            if (product) return product as Record<string, unknown>;
          }
        }
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }
  return null;
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

function normalizeImageUrl(raw: string | null | undefined, baseUrl: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = decodeHtmlEntities(raw.trim());
  if (!trimmed || trimmed.startsWith('data:')) return null;
  try {
    const resolved = trimmed.startsWith('//')
      ? new URL(`https:${trimmed}`)
      : new URL(trimmed, baseUrl);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return null;
    return resolved.toString();
  } catch {
    return null;
  }
}

function extractJsonLdImage(ld: Record<string, unknown> | null, baseUrl: string): string | null {
  if (!ld) return null;
  const candidates = Array.isArray(ld.image) ? ld.image : [ld.image];
  for (const item of candidates) {
    if (typeof item === 'string') {
      const url = normalizeImageUrl(item, baseUrl);
      if (url) return url;
    } else if (item && typeof item === 'object') {
      const obj = item as Record<string, unknown>;
      const raw =
        (typeof obj.url === 'string' && obj.url) ||
        (typeof obj.contentUrl === 'string' && obj.contentUrl) ||
        null;
      const url = normalizeImageUrl(raw, baseUrl);
      if (url) return url;
    }
  }
  return null;
}

function getLinkHref(html: string, rel: string): string | null {
  const patterns = [
    new RegExp(`<link[^>]+rel=["']${rel}["'][^>]+href=["']([^"']+)["']`, 'i'),
    new RegExp(`<link[^>]+href=["']([^"']+)["'][^>]+rel=["']${rel}["']`, 'i'),
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (m?.[1]) return m[1].trim();
  }
  return null;
}

/** Fallback: scans raw HTML `<img>` tags and scores likely product images. */
function extractBestHtmlImage(html: string, baseUrl: string, hintText: string): string | null {
  const imgRe = /<img\b[^>]*>/gi;
  const attrVal = (tag: string, attr: string): string | null => {
    const m = tag.match(new RegExp(`\\b${attr}=["']([^"']+)["']`, 'i'));
    return m?.[1]?.trim() ?? null;
  };
  const pickFromSrcset = (srcset: string): string | null => {
    const parts = srcset
      .split(',')
      .map((p) => p.trim().split(/\s+/)[0])
      .filter(Boolean);
    return parts.length > 0 ? parts[parts.length - 1] : null;
  };

  const hintWords = hintText
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4)
    .slice(0, 8);

  let bestUrl: string | null = null;
  let bestScore = 0;
  let match: RegExpExecArray | null;
  let count = 0;

  while ((match = imgRe.exec(html)) !== null && count < 80) {
    count++;
    const tag = match[0];
    const srcset = attrVal(tag, 'srcset') || attrVal(tag, 'data-srcset');
    const rawSrc =
      attrVal(tag, 'data-src') ||
      attrVal(tag, 'data-lazy-src') ||
      (srcset ? pickFromSrcset(srcset) : null) ||
      attrVal(tag, 'src');

    const url = normalizeImageUrl(rawSrc, baseUrl);
    if (!url) continue;
    const lowerUrl = url.toLowerCase();

    // Skip icons, SVGs, logos, sprites, and tracking pixels
    if (
      /\.svg(\?|$)|logo|icon|sprite|favicon|avatar|badge|banner|pixel|tracking|spacer|placeholder|loading/.test(
        lowerUrl
      )
    ) {
      continue;
    }

    const alt = (attrVal(tag, 'alt') || '').toLowerCase();
    const width = Number(attrVal(tag, 'width') || 0);
    const height = Number(attrVal(tag, 'height') || 0);
    if ((width > 0 && width < 100) || (height > 0 && height < 100)) continue;

    let score = 1;
    if (/assets\.myntassets\.com|images-na\.ssl-images-amazon|m\.media-amazon\.com|assets\.ajio\.com/.test(lowerUrl)) {
      score += 4;
    }
    if (/product|catalog|pdp|gallery|h_\d{3,4}|w_\d{3,4}/.test(lowerUrl)) {
      score += 2;
    }
    if (width >= 300 || height >= 300) {
      score += 2;
    }
    for (const word of hintWords) {
      if (alt.includes(word)) score += 2;
      if (lowerUrl.includes(word)) score += 1;
    }

    if (score > bestScore) {
      bestScore = score;
      bestUrl = url;
    }
  }

  return bestScore >= 3 ? bestUrl : null;
}

function normalizeColor(text: string): string | null {
  let cleaned = text;
  for (const re of BRAND_COLOR_FALSE_POSITIVES) {
    cleaned = cleaned.replace(re, ' ');
  }
  const lower = cleaned.toLowerCase();
  if (/\b(colourblocked|colorblocked|multicolou?r(?:ed)?)\b/.test(lower)) {
    return null; // Let user or image AI pick dominant color rather than guessing from "Red Tape"
  }
  for (const c of KNOWN_COLORS) {
    if (new RegExp(`\\b${c}\\b`, 'i').test(lower)) {
      if (c === 'off white' || c === 'off-white') return 'cream';
      if (c === 'sky blue' || c === 'light blue') return 'light_blue';
      if (c === 'navy blue') return 'navy';
      if (c === 'dark blue' || c === 'dark-blue') return 'navy';
      if (c === 'gray') return 'grey';
      if (c === 'burgundy') return 'maroon';
      return c.replace(/[-\s]+/g, '_');
    }
  }
  return null;
}

function extractFitAndRise(text: string): { fit: string | null; rise: string | null } {
  const lower = text.toLowerCase();
  let fit: string | null = null;
  let rise: string | null = null;

  for (const f of KNOWN_FITS) {
    if (new RegExp(`\\b${f.replace('_', ' ')}\\b`, 'i').test(lower) || lower.includes(f)) {
      if (f.includes('rise')) {
        rise = f.replace(/[-\s]+/g, '_');
      } else if (!fit) {
        fit = f.replace(/[-\s]+/g, '_');
      }
    }
  }
  return { fit, rise };
}

function extractInseam(text: string): number | null {
  const match = text.match(/inseam[^0-9]{0,12}(\d{2}(?:\.\d)?)/i);
  if (match?.[1]) {
    const val = Number(match[1]);
    if (val >= 24 && val <= 36) return val;
  }
  return null;
}

function inferCategory(text: string): {
  category: 'top' | 'bottom' | 'footwear' | 'layer';
  sub_category: string;
} {
  const lower = text.toLowerCase();
  if (/\b(sneakers?|shoes?|loafers?|derby|oxford|boots?|moccasins?|trainers?|slides?|sandals?)\b/.test(lower)) {
    const formal = /\b(formal|oxford|derby|loafer|dress)\b/.test(lower);
    const sub = /\b(loafer)\b/.test(lower)
      ? 'loafers'
      : /\b(boot)\b/.test(lower)
        ? 'boots'
        : /\b(sandal|slide)\b/.test(lower)
          ? 'sandals'
          : formal
            ? 'formal_shoes'
            : 'sneakers';
    return { category: 'footwear', sub_category: sub };
  }
  if (/\b(jackets?|blazers?|overshirts?|cardigans?|hoodies?|coats?|sweaters?|pullovers?)\b/.test(lower)) {
    const sub = /\b(blazer)\b/.test(lower)
      ? 'blazer'
      : /\b(hoodie)\b/.test(lower)
        ? 'hoodie'
        : /\b(sweater|pullover)\b/.test(lower)
          ? 'sweater'
          : /\b(overshirt)\b/.test(lower)
            ? 'overshirt'
            : 'jacket';
    return { category: 'layer', sub_category: sub };
  }
  if (/\b(jeans?|denim)\b/.test(lower)) {
    return { category: 'bottom', sub_category: 'jeans' };
  }
  if (/\b(chinos?)\b/.test(lower)) {
    return { category: 'bottom', sub_category: 'chinos' };
  }
  if (/\b(trousers?|pants?|slacks?|joggers?|shorts?)\b/.test(lower)) {
    const sub = /\b(shorts?)\b/.test(lower)
      ? 'shorts'
      : /\b(joggers?)\b/.test(lower)
        ? 'joggers'
        : 'trousers';
    return { category: 'bottom', sub_category: sub };
  }
  if (/\b(polo)\b/.test(lower)) {
    return { category: 'top', sub_category: 'polo' };
  }
  if (/\b(t-shirt|tshirt|tee|henley)\b/.test(lower)) {
    return { category: 'top', sub_category: 'tshirt' };
  }
  if (/\b(kurta|sherwani)\b/.test(lower)) {
    return { category: 'top', sub_category: 'kurta' };
  }
  if (/\b(shirt|oxford|linen shirt|casual shirt|formal shirt)\b/.test(lower)) {
    return { category: 'top', sub_category: 'shirt' };
  }
  return { category: 'top', sub_category: 'general' };
}

function inferOccasion(text: string): string[] {
  const lower = text.toLowerCase();
  if (/\b(kurta|sherwani|nehru|ethnic|festive)\b/.test(lower)) return ['ethnic'];
  if (/\b(formal|oxford|derby|dress shoe|suit|trouser)\b/.test(lower)) return ['formal', 'smart_casual'];
  if (/\b(running|gym|training|workout|jogger|track|sport)\b/.test(lower)) return ['sporty', 'casual'];
  if (/\b(blazer|polo|chino|loafer|smart casual)\b/.test(lower)) return ['smart_casual', 'casual'];
  return ['casual'];
}

function inferMerchant(hostname: string): 'myntra' | 'ajio' | 'zudio' | 'amazon' | 'other' {
  const h = hostname.toLowerCase();
  if (h.includes('myntra')) return 'myntra';
  if (h.includes('ajio')) return 'ajio';
  if (h.includes('zudio')) return 'zudio';
  if (h.includes('amazon') || h.includes('amzn')) return 'amazon';
  return 'other';
}

function extractMyntraStyleId(parsedUrl: URL): string | null {
  const m = parsedUrl.pathname.match(/\/(\d{6,10})(?:\/buy)?\/?$/i);
  if (m?.[1]) return m[1];
  for (const key of ['styleId', 'styleid', 'style_id', 'productId', 'product_id', 'pid']) {
    const val = parsedUrl.searchParams.get(key);
    if (val && /^\d{6,10}$/.test(val.trim())) return val.trim();
  }
  return null;
}

function sanitizeSourceUrl(parsedUrl: URL, merchant: string, myntraStyleId: string | null): string {
  if (merchant === 'myntra' && myntraStyleId) {
    return `https://www.myntra.com/${myntraStyleId}`;
  }
  const clean = new URL(parsedUrl.toString());
  for (const key of Array.from(clean.searchParams.keys())) {
    if (PRIVACY_QUERY_PARAMS.has(key.toLowerCase())) {
      clean.searchParams.delete(key);
    }
  }
  return clean.toString();
}

function extractQueryParamName(parsedUrl: URL): string {
  const candidates = ['productName', 'product_name', 'title', 'name', 'itemName', 'p'];
  for (const key of candidates) {
    const val = parsedUrl.searchParams.get(key);
    if (val && val.trim().length > 2) {
      return val.trim().replace(/\s+/g, ' ').slice(0, 100);
    }
  }
  return '';
}

function parsePrice(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return Math.round(raw);
  if (typeof raw === 'string') {
    const cleaned = raw.replace(/[^0-9.]/g, '');
    const num = Number(cleaned);
    if (Number.isFinite(num) && num > 0) return Math.round(num);
  }
  return null;
}

function resolveMyntraImage(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const absolute = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
  if (absolute.startsWith('http://') || absolute.startsWith('https://')) {
    return absolute
      .replaceAll('($height)', '1080')
      .replaceAll('($width)', '810')
      .replaceAll('($qualityPercentage)', '85');
  }
  return null;
}

interface ParsedPartial {
  name?: string;
  image_url?: string | null;
  color?: string | null;
  fit?: string | null;
  rise?: string | null;
  inseam_in?: number | null;
  price?: number | null;
  category?: 'top' | 'bottom' | 'footwear' | 'layer';
  sub_category?: string;
}

function parseMyntraPdpData(pdp: Record<string, unknown>): ParsedPartial {
  const rawName = typeof pdp.name === 'string' ? pdp.name.trim() : '';
  const priceObj = pdp.price as Record<string, unknown> | undefined;
  const price =
    parsePrice(priceObj?.discounted) ||
    parsePrice(priceObj?.mrp) ||
    parsePrice(pdp.mrp);

  const media = pdp.media as
    | { albums?: Array<{ images?: Array<{ src?: string; secureSrc?: string; imageURL?: string }> }> }
    | undefined;
  let firstImg: string | undefined;
  if (Array.isArray(media?.albums)) {
    for (const album of media.albums) {
      for (const img of album?.images ?? []) {
        const candidate = img?.secureSrc || img?.src || img?.imageURL;
        if (candidate) {
          firstImg = candidate;
          break;
        }
      }
      if (firstImg) break;
    }
  }
  if (!firstImg) {
    firstImg =
      (typeof pdp.searchImage === 'string' && pdp.searchImage) ||
      (typeof pdp.defaultImage === 'string' && pdp.defaultImage) ||
      undefined;
  }
  const image_url = resolveMyntraImage(firstImg);

  const baseColour = typeof pdp.baseColour === 'string' ? pdp.baseColour : '';
  const attrs = (pdp.articleAttributes ?? {}) as Record<string, unknown>;
  const attrText = Object.values(attrs)
    .filter((v) => typeof v === 'string')
    .join(' ');
  const combined = `${rawName} ${baseColour} ${attrText}`;
  const { fit, rise } = extractFitAndRise(combined);
  const inferred = inferCategory(combined);

  return {
    name: rawName ? rawName.slice(0, 100) : undefined,
    image_url,
    color: normalizeColor(baseColour) || normalizeColor(combined),
    fit,
    rise,
    inseam_in: extractInseam(combined),
    price,
    category: inferred.category,
    sub_category: inferred.sub_category,
  };
}

async function fetchMyntraGateway(
  styleId: string,
  signal: AbortSignal
): Promise<{ data: ParsedPartial | null; diag: string }> {
  try {
    const res = await fetch(`https://www.myntra.com/gateway/v2/product/${styleId}`, {
      signal,
      headers: {
        Accept: 'application/json, text/plain, */*',
        'Accept-Language': 'en-IN,en;q=0.9',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Referer: `https://www.myntra.com/${styleId}`,
        Origin: 'https://www.myntra.com',
        'x-meta-app': 'channel=web',
        'x-requested-with': 'browser',
      },
    });
    if (!res.ok) return { data: null, diag: `gw_http_${res.status}` };
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('json')) return { data: null, diag: 'gw_non_json' };
    const json = (await res.json()) as Record<string, unknown>;
    const pdp = (json.style ?? json.pdpData ?? json) as Record<string, unknown>;
    if (!pdp || typeof pdp !== 'object') return { data: null, diag: 'gw_empty_pdp' };
    const parsed = parseMyntraPdpData(pdp);
    return parsed.name || parsed.image_url
      ? { data: parsed, diag: parsed.image_url ? 'gw_ok' : 'gw_no_image' }
      : { data: null, diag: 'gw_no_fields' };
  } catch (err) {
    return {
      data: null,
      diag: err instanceof Error && err.name === 'AbortError' ? 'gw_timeout' : 'gw_error',
    };
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!handleCorsAndMethod(req, res, ['POST'])) return;
  if (!verifyAppKey(req, res)) return;

  const { url } = (req.body ?? {}) as { url?: string };
  if (!url || typeof url !== 'string') {
    res.status(400).json({ error: 'A valid shopping URL is required.' });
    return;
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url.trim());
    if (!['http:', 'https:'].includes(parsedUrl.protocol) || isBlockedHost(parsedUrl.hostname)) {
      res.status(400).json({ error: 'Invalid or disallowed URL host.' });
      return;
    }
  } catch {
    res.status(400).json({ error: 'Malformed URL.' });
    return;
  }

  try {
    // Resolve DNS up front to block domains that rebind to internal/private IPs.
    await assertSafeHost(parsedUrl.hostname);
  } catch {
    res.status(400).json({ error: 'Invalid or disallowed URL host.' });
    return;
  }

  const merchant = inferMerchant(parsedUrl.hostname);
  const myntraStyleId = merchant === 'myntra' ? extractMyntraStyleId(parsedUrl) : null;
  const cleanSourceUrl = sanitizeSourceUrl(parsedUrl, merchant, myntraStyleId);

  // Extract instant hints from query params (e.g. Myntra order link ?productName=...) and pathname slug
  const queryName = extractQueryParamName(parsedUrl);
  const slugHint = decodeURIComponent(parsedUrl.pathname).replace(/[-_/]+/g, ' ').trim();
  const queryColor =
    parsedUrl.searchParams.get('color') || parsedUrl.searchParams.get('colour') || '';
  const hintCombined = [queryName, queryColor, slugHint].filter(Boolean).join(' ');

  const diags: string[] = [];
  if (merchant === 'myntra' && !myntraStyleId) {
    diags.push('no_style_id');
  }

  const fallbackMeta = (extraDiag?: string) => {
    if (extraDiag) diags.push(extraDiag);
    const diagSuffix = diags.length > 0 ? ` [${diags.join(', ')}]` : '';
    const inferred = inferCategory(hintCombined);
    const { fit, rise } = extractFitAndRise(hintCombined);
    const color = normalizeColor(queryColor) || normalizeColor(hintCombined);
    const occasion = inferOccasion(hintCombined);
    const hasName = Boolean(queryName);
    return {
      ok: false,
      reason: hasName ? 'partial_from_url' : 'blocked_or_empty',
      source_url: cleanSourceUrl,
      merchant,
      name: queryName,
      image_url: null,
      color,
      fit,
      rise,
      inseam_in: extractInseam(hintCombined),
      price: null,
      category: inferred.category,
      sub_category: inferred.sub_category,
      occasion,
      needs_manual_input: true,
      note: hasName
        ? `Got product name & category from the link (${merchant} blocked photo/price${diagSuffix}). Upload a screenshot to grab the image & price, or save now.`
        : `Couldn't read this link automatically${diagSuffix}. Upload a screenshot of the product page to auto-tag it.`,
    };
  };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7500);

  try {
    // Strategy 1: Myntra gateway JSON endpoint (cleanest data when not bot-blocked)
    if (merchant === 'myntra' && myntraStyleId) {
      const gwResult = await fetchMyntraGateway(myntraStyleId, controller.signal);
      diags.push(gwResult.diag);
      const gw = gwResult.data;
      if (gw?.name && gw?.image_url) {
        const mergedText = `${gw.name} ${hintCombined}`;
        res.status(200).json({
          ok: true,
          source_url: cleanSourceUrl,
          merchant,
          name: gw.name,
          image_url: gw.image_url,
          color: gw.color ?? normalizeColor(hintCombined),
          fit: gw.fit ?? extractFitAndRise(hintCombined).fit,
          rise: gw.rise ?? extractFitAndRise(hintCombined).rise,
          inseam_in: gw.inseam_in ?? extractInseam(hintCombined),
          price: gw.price ?? null,
          category: gw.category ?? inferCategory(mergedText).category,
          sub_category: gw.sub_category ?? inferCategory(mergedText).sub_category,
          occasion: inferOccasion(mergedText),
          needs_manual_input: !gw.color || !gw.fit,
          note:
            !gw.color || !gw.fit
              ? 'Imported from Myntra — fill any missing color or fit.'
              : undefined,
        });
        return;
      }
    }

    // Strategy 2: HTML fetch (use clean canonical URL for Myntra to avoid order-link redirects)
    const targetUrl =
      merchant === 'myntra' && myntraStyleId ? cleanSourceUrl : parsedUrl.toString();

    const response = await safeFetch(targetUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-IN,en;q=0.9',
      },
    });

    if (!response.ok) {
      res.status(200).json(fallbackMeta(`html_http_${response.status}`));
      return;
    }

    const html = await readTextCapped(response, MAX_HTML_BYTES);

    // Strategy 2a: Myntra embedded `window.__myx` state
    let myx: ParsedPartial | null = null;
    if (merchant === 'myntra' && html.includes('window.__myx')) {
      const root = extractBalancedJsonObject(html, 'window.__myx =');
      const pdp = (root?.pdpData ?? null) as Record<string, unknown> | null;
      if (pdp) myx = parseMyntraPdpData(pdp);
    }

    // Strategy 2b: JSON-LD + OpenGraph/Twitter meta tags + scored `<img>` fallback
    const ld = extractJsonLdProduct(html);
    const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);

    const rawName =
      myx?.name ||
      (typeof ld?.name === 'string' ? ld.name : null) ||
      getMetaContent(html, 'og:title') ||
      queryName ||
      (titleMatch?.[1] ? titleMatch[1].trim() : '') ||
      '';

    const name = decodeHtmlEntities(rawName.split('|')[0].trim()).slice(0, 100);

    const image_url =
      myx?.image_url ||
      normalizeImageUrl(getMetaContent(html, 'og:image:secure_url'), targetUrl) ||
      normalizeImageUrl(getMetaContent(html, 'og:image'), targetUrl) ||
      normalizeImageUrl(getMetaContent(html, 'twitter:image'), targetUrl) ||
      normalizeImageUrl(getMetaContent(html, 'twitter:image:src'), targetUrl) ||
      normalizeImageUrl(getLinkHref(html, 'image_src'), targetUrl) ||
      extractJsonLdImage(ld, targetUrl) ||
      extractBestHtmlImage(html, targetUrl, `${name} ${hintCombined}`);

    if (!image_url) {
      diags.push(myx ? 'myx_no_image' : 'no_image_in_html');
    }

    const offers = ld?.offers as Record<string, unknown> | undefined;
    const price =
      myx?.price ??
      (parsePrice(offers?.price) ||
        parsePrice(getMetaContent(html, 'product:price:amount')) ||
        parsePrice(getMetaContent(html, 'og:price:amount')));

    const combinedText = `${name} ${hintCombined} ${typeof ld?.color === 'string' ? ld.color : ''}`;
    const color =
      myx?.color ||
      (typeof ld?.color === 'string' ? normalizeColor(ld.color) : null) ||
      normalizeColor(combinedText);
    const { fit, rise } = myx?.fit || myx?.rise
      ? { fit: myx.fit ?? null, rise: myx.rise ?? null }
      : extractFitAndRise(combinedText);
    const inseam_in = myx?.inseam_in ?? extractInseam(html.slice(0, 120000));
    const inferred = myx?.category
      ? { category: myx.category, sub_category: myx.sub_category ?? 'general' }
      : inferCategory(combinedText);
    const occasion = inferOccasion(combinedText);

    const blockedOrEmpty = !name || !image_url;
    const needs_manual_input = blockedOrEmpty || !color || !fit;
    const diagSuffix = diags.length > 0 ? ` [${diags.join(', ')}]` : '';

    res.status(200).json({
      ok: !blockedOrEmpty,
      reason: blockedOrEmpty
        ? name
          ? 'partial_from_url'
          : 'blocked_or_empty'
        : undefined,
      source_url: cleanSourceUrl,
      merchant,
      name,
      image_url,
      color,
      fit,
      rise,
      inseam_in,
      price,
      category: inferred.category,
      sub_category: inferred.sub_category,
      occasion,
      needs_manual_input,
      note: blockedOrEmpty
        ? name
          ? `Got product name & category from the link (${merchant} blocked photo/price${diagSuffix}). Upload a screenshot to grab the image & price, or save now.`
          : `Couldn't read this link automatically${diagSuffix}. Upload a screenshot of the product page to auto-tag it.`
        : needs_manual_input
          ? 'Extracted what was available — fill any missing color, fit, or inseam.'
          : undefined,
    });
  } catch (err) {
    const code = err instanceof Error && err.name === 'AbortError' ? 'timeout' : 'fetch_error';
    res.status(200).json(fallbackMeta(code));
  } finally {
    clearTimeout(timeout);
  }
}
