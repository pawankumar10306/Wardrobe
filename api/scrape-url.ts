import type { VercelRequest, VercelResponse } from '@vercel/node';
import { verifyAppKey, handleCorsAndMethod } from './_auth.js';

const KNOWN_COLORS = [
  'charcoal',
  'light blue',
  'sky blue',
  'off white',
  'off-white',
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

function isBlockedHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (lower === 'localhost' || lower.endsWith('.local')) return true;
  if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(lower)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(lower)) return true;
  if (lower === '::1' || lower.startsWith('[fc') || lower.startsWith('[fd')) return true;
  return false;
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

function extractJsonLdProduct(html: string): Record<string, unknown> | null {
  const scriptRe = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  while ((match = scriptRe.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(match[1].trim()) as unknown;
      const list = Array.isArray(parsed) ? parsed : [parsed];
      for (const entry of list) {
        if (entry && typeof entry === 'object') {
          const obj = entry as Record<string, unknown>;
          if (obj['@type'] === 'Product') return obj;
          if (Array.isArray(obj['@graph'])) {
            const product = obj['@graph'].find(
              (g) => g && typeof g === 'object' && (g as Record<string, unknown>)['@type'] === 'Product'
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

function normalizeColor(text: string): string | null {
  const lower = text.toLowerCase();
  for (const c of KNOWN_COLORS) {
    if (new RegExp(`\\b${c}\\b`, 'i').test(lower)) {
      if (c === 'off white' || c === 'off-white') return 'cream';
      if (c === 'sky blue' || c === 'light blue') return 'light_blue';
      if (c === 'gray') return 'grey';
      if (c === 'burgundy') return 'maroon';
      return c.replace(/\s+/g, '_');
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
  if (/\b(sneaker|shoe|loafer|derby|oxford|boot|moccasin)\b/.test(lower)) {
    const formal = /\b(formal|oxford|derby|loafer|dress)\b/.test(lower);
    return { category: 'footwear', sub_category: formal ? 'formal_shoes' : 'sneakers' };
  }
  if (/\b(jacket|blazer|overshirt|cardigan|hoodie|coat|sweater)\b/.test(lower)) {
    return { category: 'layer', sub_category: 'jacket' };
  }
  if (/\b(jean|denim)\b/.test(lower)) {
    return { category: 'bottom', sub_category: 'jeans' };
  }
  if (/\b(chino)\b/.test(lower)) {
    return { category: 'bottom', sub_category: 'chinos' };
  }
  if (/\b(trouser|pant|slack)\b/.test(lower)) {
    return { category: 'bottom', sub_category: 'trousers' };
  }
  if (/\b(shirt|oxford|linen shirt|casual shirt|formal shirt)\b/.test(lower)) {
    return { category: 'top', sub_category: 'shirt' };
  }
  if (/\b(t-shirt|tee|polo|henley)\b/.test(lower)) {
    return { category: 'top', sub_category: 'tshirt' };
  }
  return { category: 'top', sub_category: 'general' };
}

function inferMerchant(hostname: string): 'myntra' | 'ajio' | 'zudio' | 'amazon' | 'other' {
  const h = hostname.toLowerCase();
  if (h.includes('myntra')) return 'myntra';
  if (h.includes('ajio')) return 'ajio';
  if (h.includes('zudio')) return 'zudio';
  if (h.includes('amazon') || h.includes('amzn')) return 'amazon';
  return 'other';
}

function parsePrice(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.round(raw);
  if (typeof raw === 'string') {
    const cleaned = raw.replace(/[^0-9.]/g, '');
    const num = Number(cleaned);
    if (Number.isFinite(num) && num > 0) return Math.round(num);
  }
  return null;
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

  const merchant = inferMerchant(parsedUrl.hostname);
  // Fallback hint from URL path slug if fetch gets blocked
  const slugHint = decodeURIComponent(parsedUrl.pathname).replace(/[-_/]+/g, ' ');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch(parsedUrl.toString(), {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'en-IN,en;q=0.9',
      },
    });

    if (!response.ok) {
      const { category, sub_category } = inferCategory(slugHint);
      const { fit, rise } = extractFitAndRise(slugHint);
      res.status(200).json({
        ok: false,
        reason: 'blocked_or_empty',
        source_url: parsedUrl.toString(),
        merchant,
        name: '',
        image_url: null,
        color: normalizeColor(slugHint),
        fit,
        rise,
        inseam_in: extractInseam(slugHint),
        price: null,
        category,
        sub_category,
        needs_manual_input: true,
        note: `Site returned HTTP ${response.status}. Upload a screenshot to auto-tag it.`,
      });
      return;
    }

    const html = await response.text();
    const ld = extractJsonLdProduct(html);
    const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);

    const rawName =
      (typeof ld?.name === 'string' ? ld.name : null) ||
      getMetaContent(html, 'og:title') ||
      (titleMatch?.[1] ? titleMatch[1].trim() : '') ||
      '';

    const name = rawName.split('|')[0].trim().slice(0, 100);

    const ldImage = ld?.image;
    const image_url =
      getMetaContent(html, 'og:image') ||
      (typeof ldImage === 'string'
        ? ldImage
        : Array.isArray(ldImage) && typeof ldImage[0] === 'string'
          ? ldImage[0]
          : null);

    const offers = ld?.offers as Record<string, unknown> | undefined;
    const price =
      parsePrice(offers?.price) ||
      parsePrice(getMetaContent(html, 'product:price:amount')) ||
      parsePrice(getMetaContent(html, 'og:price:amount'));

    // Lean analysis strictly for color, fit/rise/inseam, and category
    const combinedText = `${name} ${slugHint} ${typeof ld?.color === 'string' ? ld.color : ''}`;
    const color =
      (typeof ld?.color === 'string' ? normalizeColor(ld.color) : null) ||
      normalizeColor(combinedText);
    const { fit, rise } = extractFitAndRise(combinedText);
    const inseam_in = extractInseam(html.slice(0, 120000));
    const { category, sub_category } = inferCategory(combinedText);

    const blockedOrEmpty = !name || !image_url;
    const needs_manual_input = blockedOrEmpty || !color || !fit;

    res.status(200).json({
      ok: !blockedOrEmpty,
      reason: blockedOrEmpty ? 'blocked_or_empty' : undefined,
      source_url: parsedUrl.toString(),
      merchant,
      name,
      image_url,
      color,
      fit,
      rise,
      inseam_in,
      price,
      category,
      sub_category,
      needs_manual_input,
      note: blockedOrEmpty
        ? 'Couldn\'t read this link automatically. Upload a screenshot of the product page to auto-tag it.'
        : needs_manual_input
          ? 'Extracted what was available — fill any missing color, fit, or inseam.'
          : undefined,
    });
  } catch {
    const { category, sub_category } = inferCategory(slugHint);
    const { fit, rise } = extractFitAndRise(slugHint);
    res.status(200).json({
      ok: false,
      reason: 'blocked_or_empty',
      source_url: parsedUrl.toString(),
      merchant,
      name: '',
      image_url: null,
      color: normalizeColor(slugHint),
      fit,
      rise,
      inseam_in: extractInseam(slugHint),
      price: null,
      category,
      sub_category,
      needs_manual_input: true,
      note: 'Couldn\'t read this link automatically. Upload a screenshot of the product page to auto-tag it.',
    });
  } finally {
    clearTimeout(timeout);
  }
}
