import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { SupabaseClient } from '@supabase/supabase-js';
import { parseOptionalText } from './_wardrobeHelpers.js';

/** POST (resource=outfits): save a new outfit combination. */
export async function handleCreateOutfit(
  supabase: SupabaseClient,
  req: VercelRequest,
  res: VercelResponse
) {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const payload = {
    name: parseOptionalText(body.name, 80),
    top_id: typeof body.top_id === 'string' && body.top_id ? body.top_id : null,
    bottom_id: typeof body.bottom_id === 'string' && body.bottom_id ? body.bottom_id : null,
    layer_id: typeof body.layer_id === 'string' && body.layer_id ? body.layer_id : null,
    footwear_id: typeof body.footwear_id === 'string' && body.footwear_id ? body.footwear_id : null,
    occasion: parseOptionalText(body.occasion, 40),
    favorite: body.favorite === undefined ? true : Boolean(body.favorite),
  };
  if (!payload.top_id && !payload.bottom_id) {
    res.status(400).json({ error: 'At least top_id or bottom_id is required.' });
    return;
  }
  const { data: outfit, error } = await supabase.from('saved_outfits').insert(payload).select('*').single();
  if (error) throw error;
  res.status(201).json({ outfit });
}

/** PATCH (resource=outfits): rename/favorite/log-wear on a saved outfit. */
export async function handlePatchOutfit(
  supabase: SupabaseClient,
  req: VercelRequest,
  res: VercelResponse
) {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const id = typeof body.id === 'string' ? body.id : '';
  if (!id) {
    res.status(400).json({ error: 'Outfit id is required.' });
    return;
  }
  const patch: Record<string, unknown> = {};
  if (body.name !== undefined) patch.name = parseOptionalText(body.name, 80);
  if (body.favorite !== undefined) patch.favorite = Boolean(body.favorite);
  if (body.occasion !== undefined) patch.occasion = parseOptionalText(body.occasion, 40);
  if (body.logWear === true) {
    const { data: current, error: fetchErr } = await supabase
      .from('saved_outfits')
      .select('times_worn')
      .eq('id', id)
      .single();
    if (fetchErr) throw fetchErr;
    patch.times_worn = (Number(current?.times_worn) || 0) + 1;
    patch.last_worn_at = new Date().toISOString();
  } else {
    if (body.times_worn !== undefined) {
      const n = Number(body.times_worn);
      if (Number.isFinite(n) && n >= 0) patch.times_worn = Math.floor(n);
    }
    if (body.last_worn_at !== undefined) {
      patch.last_worn_at = typeof body.last_worn_at === 'string' ? body.last_worn_at : null;
    }
  }
  const { data: outfit, error } = await supabase
    .from('saved_outfits')
    .update(patch)
    .eq('id', id)
    .select('*')
    .single();
  if (error) throw error;
  res.status(200).json({ outfit });
}

/** DELETE (resource=outfits): remove a saved outfit. */
export async function handleDeleteOutfit(
  supabase: SupabaseClient,
  req: VercelRequest,
  res: VercelResponse
) {
  const id = typeof req.query.id === 'string' ? req.query.id : '';
  if (!id) {
    res.status(400).json({ error: 'Query param id is required.' });
    return;
  }
  const { error } = await supabase.from('saved_outfits').delete().eq('id', id);
  if (error) throw error;
  res.status(200).json({ deleted: true, id });
}
