import { GoogleGenAI } from '@google/genai';

/**
 * Long-term-supported Gemini model for fast multimodal structured extraction.
 * - `gemini-2.5-flash` is deprecated and auto-routes to `gemini-3.5-flash-lite` as of Dec 1, 2026.
 * - `gemini-3.5-flash-lite` is stable GA with no shutdown date announced, lowest cost, and supports
 *   `thinkingLevel: MINIMAL` for low-latency JSON classification.
 * Override via the `GEMINI_MODEL` env var without code changes.
 */
export const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';

let cachedClient: GoogleGenAI | null = null;
let cachedKey: string | null = null;

export function getGeminiClient(apiKey: string): GoogleGenAI {
  if (!cachedClient || cachedKey !== apiKey) {
    cachedClient = new GoogleGenAI({ apiKey });
    cachedKey = apiKey;
  }
  return cachedClient;
}

export function stripDataUrlPrefix(input: string): string {
  const idx = input.indexOf(',');
  return input.startsWith('data:') && idx !== -1 ? input.slice(idx + 1) : input;
}
