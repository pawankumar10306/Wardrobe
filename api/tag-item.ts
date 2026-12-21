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

  const { imageBase64, mimeType, hintName, source_url } = (req.body ?? {}) as {
    imageBase64?: string;
    mimeType?: string;
    hintName?: string;
    source_url?: string;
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
            'Analyze this clothing item cutout photo or shopping product page screenshot and classify it for a personal men\'s wardrobe.',
            hintName ? `User hint: ${hintName}` : '',
            source_url ? `Source URL: ${source_url}` : '',
            'Use simple lowercase color names (e.g., white, cream, beige, olive, navy, light_blue, charcoal, grey, black, maroon, indigo, khaki, brown).',
            'Return hex_color as a valid 6-digit hex code (e.g. #556B2F) matching the dominant garment color, ignoring white/background pixels.',
            'For fit, use values like slim_tapered, straight, slim, regular, relaxed, baggy, oversized, pleated, skinny, longline, crop, ankle_length if visible or stated, otherwise null.',
            'For rise (bottoms only), use low_rise, mid_rise, high_rise, or null.',
            'For inseam_in (bottoms only, numeric inches e.g. 30), extract if shown on a product page screenshot, otherwise null.',
            'For price (integer INR), extract if clearly visible on a product page screenshot, otherwise null.',
            'For occasion, return 1 to 3 items from: casual, smart_casual, formal, ethnic, sporty.',
          ]
            .filter(Boolean)
            .join(' '),
        },
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            name: { type: Type.STRING, description: 'Short descriptive item name (2-5 words)' },
            category: {
              type: Type.STRING,
              enum: ['top', 'bottom', 'footwear', 'layer'],
            },
            sub_category: {
              type: Type.STRING,
              description: 'e.g. shirt, tshirt, polo, jeans, chinos, trousers, sneakers, formal_shoes, jacket',
            },
            color: { type: Type.STRING },
            hex_color: {
              type: Type.STRING,
              description: 'Valid 6-digit hex string for dominant garment color, e.g. #556B2F',
            },
            fit: { type: Type.STRING, nullable: true },
            rise: { type: Type.STRING, nullable: true },
            inseam_in: { type: Type.NUMBER, nullable: true },
            price: { type: Type.INTEGER, nullable: true },
            occasion: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: ['name', 'category', 'sub_category', 'color', 'hex_color', 'occasion'],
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
    console.error('/api/tag-item error:', err);
    res.status(500).json({ error: (err as Error).message || 'Failed to tag item.' });
  }
}
