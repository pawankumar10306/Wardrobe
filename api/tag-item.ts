import { ThinkingLevel, Type } from '@google/genai';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { verifyAppKey, handleCorsAndMethod } from './_auth.js';
import { GEMINI_MODEL, getGeminiClient, stripDataUrlPrefix } from './_gemini.js';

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

  const ai = getGeminiClient(apiKey);
  const cleanB64 = stripDataUrlPrefix(imageBase64);
  const safeMime = mimeType && mimeType.startsWith('image/') ? mimeType : 'image/webp';

  try {
    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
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
            'Return color as the single dominant garment color. For colourblocked or multi-color items (e.g. sneakers with white base + navy + grey panels), return up to 3 additional visible accent colors in secondary_colors (excluding the dominant color); return an empty array [] for solid single-color items.',
            'Return hex_color as a valid 6-digit hex code (e.g. #556B2F) matching the dominant garment color, ignoring white/background pixels.',
            'For pattern, return one of: solid, striped, checked, printed, textured (or null if unclear).',
            'For fabric, return a short lowercase fabric guess if clearly visible or stated (e.g. cotton, linen, denim, polyester, fleece, wool, silk, knit), otherwise null.',
            'For season, return 1 to 3 items from: summer, monsoon, winter, all_season.',
            'For fit, use values like slim_tapered, straight, slim, regular, relaxed, baggy, oversized, pleated, skinny, longline, crop, ankle_length if visible or stated, otherwise null.',
            'For rise (bottoms only), use low_rise, mid_rise, high_rise, or null.',
            'For inseam_in (bottoms only, numeric inches e.g. 30), extract if shown on a product page screenshot, otherwise null.',
            'For price (integer INR), extract if clearly visible on a product page screenshot, otherwise null.',
            'For occasion, return 1 to 3 items from: casual, smart_casual, formal, ethnic, sporty.',
            'For garment_box, return [ymin, xmin, ymax, xmax] normalized from 0 to 1000 tightly bounding ONLY the single main target garment (exclude shopping app UI like rating badges, hearts, share buttons, prices, offers, size selectors, and thumbnails; exclude the person\'s head/face and separate garments such as jeans when tagging a jacket/shirt; if the photo shows side-by-side views or a collage, pick the single clearest product view — preferring a clean white-background shot when available). Return null if the image is already a clean tight flat-lay of just the single item.',
          ]
            .filter(Boolean)
            .join(' '),
        },
      ],
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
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
            secondary_colors: {
              type: Type.ARRAY,
              description:
                'Up to 3 additional visible accent colors for multi-color or colourblocked items (excluding primary color). Empty array for solid items.',
              items: { type: Type.STRING },
            },
            hex_color: {
              type: Type.STRING,
              description: 'Valid 6-digit hex string for dominant garment color, e.g. #556B2F',
            },
            pattern: {
              type: Type.STRING,
              nullable: true,
              enum: ['solid', 'striped', 'checked', 'printed', 'textured'],
            },
            fabric: {
              type: Type.STRING,
              nullable: true,
              description: 'e.g. cotton, linen, denim, fleece, wool, knit',
            },
            season: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: '1 to 3 values from: summer, monsoon, winter, all_season',
            },
            fit: { type: Type.STRING, nullable: true },
            rise: { type: Type.STRING, nullable: true },
            inseam_in: { type: Type.NUMBER, nullable: true },
            price: { type: Type.INTEGER, nullable: true },
            occasion: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            garment_box: {
              type: Type.ARRAY,
              nullable: true,
              description:
                'Normalized [ymin, xmin, ymax, xmax] (0-1000) bounding box around ONLY the single target garment, excluding app UI, head/face, duplicate poses, and other garments.',
              items: { type: Type.INTEGER },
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
