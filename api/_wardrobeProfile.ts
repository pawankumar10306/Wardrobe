import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { SupabaseClient } from '@supabase/supabase-js';

/** PATCH (resource=profile): update body-measurement and preference fields. */
export async function handlePatchProfile(
  supabase: SupabaseClient,
  req: VercelRequest,
  res: VercelResponse
) {
  const body = (req.body ?? {}) as Record<string, unknown>;

  const parseNullableNum = (raw: unknown): number | null => {
    if (raw === null || raw === '') return null;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : null;
  };

  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (body.monthly_budget !== undefined) patch.monthly_budget = Number(body.monthly_budget);
  if (body.target_inseam !== undefined) patch.target_inseam = Number(body.target_inseam);
  if (body.waist_size !== undefined) patch.waist_size = Number(body.waist_size);
  if (body.height_cm !== undefined) patch.height_cm = Number(body.height_cm);
  if (body.weight_kg !== undefined) patch.weight_kg = Number(body.weight_kg);
  if (body.chest_in !== undefined) patch.chest_in = parseNullableNum(body.chest_in);
  if (body.shoulder_in !== undefined) patch.shoulder_in = parseNullableNum(body.shoulder_in);
  if (body.shoe_size_uk !== undefined) patch.shoe_size_uk = parseNullableNum(body.shoe_size_uk);
  if (body.shirt_size !== undefined) {
    patch.shirt_size =
      typeof body.shirt_size === 'string' && body.shirt_size.trim()
        ? body.shirt_size.trim().toUpperCase().slice(0, 12)
        : null;
  }
  if (Array.isArray(body.preferred_fits)) patch.preferred_fits = body.preferred_fits;
  if (Array.isArray(body.avoid_fits)) patch.avoid_fits = body.avoid_fits;

  const { data: profile, error } = await supabase
    .from('user_profile')
    .update(patch)
    .eq('id', 'default')
    .select('*')
    .single();
  if (error) throw error;

  res.status(200).json({ profile });
}
