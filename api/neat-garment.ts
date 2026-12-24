import crypto from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { verifyAppKey, handleCorsAndMethod } from './_auth.js';
import { getGeminiClient } from './_gemini.js';
import { getServiceSupabase, STORAGE_BUCKET, attachSignedUrls } from './_supabase.js';

const NEAT_MODEL = process.env.GEMINI_NEAT_MODEL || 'gemini-nano-banana-2.1';

function extForMime(mime: string): string {
  if (mime === 'image/webp') return 'webp';
  if (mime === 'image/jpeg' || mime === 'image/jpg') return 'jpg';
  return 'png';
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!handleCorsAndMethod(req, res, ['POST'])) return;
  if (!verifyAppKey(req, res)) return;

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    res.status(500).json({ error: 'GEMINI_API_KEY is not configured.' });
    return;
  }

  const body = (req.body ?? {}) as { id?: string; autoActivate?: boolean };
  const id = typeof body.id === 'string' ? body.id.trim() : '';
  const autoActivate = body.autoActivate !== false;

  if (!id) {
    res.status(400).json({ error: 'Item id is required.' });
    return;
  }

  let supabase;
  try {
    supabase = getServiceSupabase();
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
    return;
  }

  try {
    const { data: item, error: fetchErr } = await supabase
      .from('wardrobe_items')
      .select('id, name, category, sub_category, color, pattern, fabric, storage_path, neat_storage_path, image_url')
      .eq('id', id)
      .single();

    if (fetchErr || !item) {
      res.status(404).json({ error: 'Wardrobe item not found.' });
      return;
    }

    // Load original image bytes (always source of truth)
    let sourceBuffer: Buffer | null = null;
    let sourceMime = 'image/webp';

    if (item.storage_path) {
      const { data: blob, error: dlErr } = await supabase.storage
        .from(STORAGE_BUCKET)
        .download(item.storage_path);
      if (dlErr || !blob) {
        throw new Error('Could not download original garment image from storage.');
      }
      sourceBuffer = Buffer.from(await blob.arrayBuffer());
      sourceMime = blob.type || (item.storage_path.endsWith('.png') ? 'image/png' : item.storage_path.endsWith('.jpg') ? 'image/jpeg' : 'image/webp');
    } else if (item.image_url && /^https?:\/\//i.test(item.image_url)) {
      const imgRes = await fetch(item.image_url);
      if (!imgRes.ok) {
        throw new Error('Could not fetch external garment image.');
      }
      sourceBuffer = Buffer.from(await imgRes.arrayBuffer());
      const ct = imgRes.headers.get('content-type');
      if (ct && ct.startsWith('image/')) {
        sourceMime = ct.split(';')[0].trim();
      }
    }

    if (!sourceBuffer) {
      res.status(400).json({ error: 'Item has no image to enhance.' });
      return;
    }

    const ai = getGeminiClient(apiKey);
    const descriptor = [
      item.color ? String(item.color).replace(/_/g, ' ') : '',
      item.pattern ? String(item.pattern).replace(/_/g, ' ') : '',
      item.fabric ? String(item.fabric) : '',
      item.sub_category ? String(item.sub_category).replace(/_/g, ' ') : item.category,
    ]
      .filter(Boolean)
      .join(' ');

    const prompt = [
      `Clean up and professionally press this exact ${descriptor} clothing item photo into a neat, freshly ironed e-commerce studio flat-lay on a pure solid white background (#FFFFFF).`,
      'Remove all wrinkles, creases, harsh shadows, and messy folds so it looks crisp, steamed, and retail-ready.',
      'STRICTLY preserve the exact original color/shade, pattern, print, embroidery, fabric texture, stitching, seams, collar shape, buttons, zippers, pockets, logos, and garment silhouette.',
      'Do NOT redesign, recolor, add accessories, add a hanger, add a mannequin, or add any text.',
      'Keep the garment centered with clean even padding around it.',
    ].join(' ');

    const safeMime =
      sourceMime === 'image/png' || sourceMime === 'image/jpeg' || sourceMime === 'image/webp'
        ? sourceMime
        : 'image/webp';

    const interaction = await ai.interactions.create({
      model: NEAT_MODEL,
      input: [
        { type: 'text', text: prompt },
        {
          type: 'image',
          mime_type: safeMime,
          data: sourceBuffer.toString('base64'),
        },
      ],
    });

    const outputs = Array.isArray(interaction.outputs) ? interaction.outputs : [];
    const imageOutput = outputs.find(
      (part) => part && typeof part === 'object' && 'type' in part && part.type === 'image' && 'data' in part && typeof part.data === 'string' && part.data.length > 0
    ) as { data: string; mime_type?: string } | undefined;

    if (!imageOutput?.data) {
      res.status(502).json({ error: 'Gemini did not return an edited image.' });
      return;
    }

    const outMime = imageOutput.mime_type && imageOutput.mime_type.startsWith('image/')
      ? imageOutput.mime_type
      : 'image/png';
    const outBuffer = Buffer.from(imageOutput.data, 'base64');
    const newNeatPath = `items/neat-${crypto.randomUUID()}.${extForMime(outMime)}`;

    const { error: uploadErr } = await supabase.storage
      .from(STORAGE_BUCKET)
      .upload(newNeatPath, outBuffer, {
        contentType: outMime,
        upsert: false,
        cacheControl: '3600',
      });
    if (uploadErr) throw uploadErr;

    const patch: Record<string, unknown> = {
      neat_storage_path: newNeatPath,
    };
    if (autoActivate) {
      patch.active_image = 'neat';
    }

    const { data: updated, error: updateErr } = await supabase
      .from('wardrobe_items')
      .update(patch)
      .eq('id', id)
      .select('*')
      .single();

    if (updateErr) {
      await supabase.storage.from(STORAGE_BUCKET).remove([newNeatPath]).catch(() => {});
      throw updateErr;
    }

    // Remove previous neat image if we regenerated
    if (item.neat_storage_path && item.neat_storage_path !== newNeatPath) {
      await supabase.storage
        .from(STORAGE_BUCKET)
        .remove([item.neat_storage_path])
        .catch(() => {});
    }

    const [withSigned] = await attachSignedUrls(supabase, [updated]);
    res.status(200).json({ item: withSigned });
  } catch (err) {
    console.error('/api/neat-garment error:', err);
    res.status(500).json({ error: (err as Error).message || 'Failed to generate neat garment image.' });
  }
}
