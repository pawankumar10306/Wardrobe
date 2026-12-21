/**
 * Extracts the first valid http(s) URL from Android PWA share_target query params.
 * Apps like Myntra often pass the product link inside `text` rather than `url`.
 */
export function extractSharedProductUrl(search: string = window.location.search): string | null {
  const params = new URLSearchParams(search);
  const candidates = [params.get('url'), params.get('text'), params.get('title')].filter(
    (v): v is string => typeof v === 'string' && v.trim().length > 0
  );

  for (const raw of candidates) {
    const match = raw.match(/https?:\/\/[^\s"'<>]+/i);
    if (match?.[0]) {
      return match[0].replace(/[.,;)]+$/, '');
    }
  }
  return null;
}

export function consumeShareTarget(): string | null {
  if (typeof window === 'undefined' || window.location.pathname !== '/share') {
    return null;
  }
  const url = extractSharedProductUrl(window.location.search);
  window.history.replaceState({}, '', '/');
  return url;
}
