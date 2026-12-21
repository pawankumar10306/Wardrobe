import crypto from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';

export function isValidAppKey(provided: string | string[] | undefined, expected: string | undefined): boolean {
  if (!expected || !expected.length) return false;
  const raw = Array.isArray(provided) ? provided[0] : provided;
  if (!raw || typeof raw !== 'string') return false;

  const providedBuf = Buffer.from(raw, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');

  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

export function verifyAppKey(req: VercelRequest, res: VercelResponse): boolean {
  const expected = process.env.APP_ACCESS_KEY;
  if (!expected) {
    res.status(500).json({ error: 'Server auth is not configured (APP_ACCESS_KEY missing).' });
    return false;
  }

  const headerValue = req.headers['x-app-key'];
  if (!isValidAppKey(headerValue, expected)) {
    res.status(401).json({ error: 'Unauthorized: invalid or missing x-app-key.' });
    return false;
  }

  return true;
}

export function handleCorsAndMethod(
  req: VercelRequest,
  res: VercelResponse,
  allowedMethods: string[]
): boolean {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', [...allowedMethods, 'OPTIONS'].join(', '));
    res.status(204).end();
    return false;
  }
  if (!req.method || !allowedMethods.includes(req.method)) {
    res.setHeader('Allow', allowedMethods.join(', '));
    res.status(405).json({ error: `Method ${req.method ?? 'UNKNOWN'} not allowed.` });
    return false;
  }
  return true;
}
