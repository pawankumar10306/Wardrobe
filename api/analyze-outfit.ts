import { GoogleGenAI, Type } from '@google/genai';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { verifyAppKey, handleCorsAndMethod } from './_auth.js';

function stripDataUrlPrefix(input: string): string {
  const idx = input.indexOf(',');
  return input.startsWith('data:') && idx !== -1 ? input.slice(idx + 1) : input;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!handleCorsAndMethod(req, res, ['POST'])) return;
  if (!verifyAppKey(req, res)) return;

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    res.status(500).json({ error: 'GEMINI_API_KEY is not configured.' });
    return;
  }

  const { imageBase64, mimeType } = (req.body ?? {}) as {
    imageBase64?: string;
    mimeType?: string;
  };

  if (!imageBase64 || typeof imageBase64 !== 'string') {
    res.status(400).json({ error: 'imageBase64 is required.' });
    return;
  }

  const ai = new GoogleGenAI({ apiKey });
  const cleanB64 = stripDataUrlPrefix(imageBase64);
  const safeMime = mimeType && mimeType.startsWith('image/') ? mimeType : 'image/webp';

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: [
        {
          inlineData: {
            mimeType: safeMime,
            data: cleanB64,
          },
        },
        {
          text: [
            'You are calibrating skin undertone from a mirror selfie for personal styling.',
            'Step 1 (White-Balance Check): Inspect white or neutral objects in the frame (walls, doors, ceiling, white clothing).',
            'If there is a heavy yellow/amber or blue/green color cast, or very dim/harsh backlighting, return lighting_quality: "poor".',
            'If lighting is slightly uneven but skin tone is still reasonably readable, return "mixed". Otherwise return "good".',
            'Step 2 (Undertone Vote): Estimate apparent skin undertone as "warm", "cool", or "neutral" with confidence 0.0 to 1.0 (use lower confidence when lighting is mixed or poor).',
            'Step 3 (Detected Colors): List the main garment colors visible in the outfit using simple lowercase names (e.g., white, cream, beige, olive, navy, light_blue, charcoal, grey, black, maroon).',
            'Also return hex_color as a valid 6-digit hex code (e.g. #36454F) for the dominant garment color, ignoring skin and background pixels.',
            'Keep white_balance_note concise (1 short sentence).',
          ].join(' '),
        },
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            detected_undertone: {
              type: Type.STRING,
              enum: ['warm', 'cool', 'neutral'],
            },
            confidence: {
              type: Type.NUMBER,
            },
            lighting_quality: {
              type: Type.STRING,
              enum: ['good', 'mixed', 'poor'],
            },
            detected_colors: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            hex_color: {
              type: Type.STRING,
              description: 'Valid 6-digit hex string matching the dominant visible garment color',
            },
            white_balance_note: {
              type: Type.STRING,
            },
          },
          required: [
            'detected_undertone',
            'confidence',
            'lighting_quality',
            'detected_colors',
            'hex_color',
            'white_balance_note',
          ],
        },
      },
    });

    const text = response.text;
    if (!text) {
      res.status(502).json({ error: 'Gemini returned an empty response.' });
      return;
    }

    const parsed = JSON.parse(text);
    res.status(200).json(parsed);
  } catch (err) {
    console.error('/api/analyze-outfit error:', err);
    res.status(500).json({ error: (err as Error).message || 'Failed to analyze selfie.' });
  }
}
