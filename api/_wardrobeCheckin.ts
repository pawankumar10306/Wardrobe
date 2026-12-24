import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { SupabaseClient } from '@supabase/supabase-js';
import { applyCheckInVote } from './_undertone.js';

/** POST (resource=checkin): log a daily undertone check-in and apply its rolling-score vote. */
export async function handleCheckin(
  supabase: SupabaseClient,
  req: VercelRequest,
  res: VercelResponse
) {
  const body = (req.body ?? {}) as Record<string, unknown>;

  const detected_undertone = String(body.detected_undertone ?? 'neutral');
  const lighting_quality = String(body.lighting_quality ?? 'poor');
  const detected_colors = Array.isArray(body.detected_colors)
    ? body.detected_colors.map((c) => String(c).toLowerCase().trim()).filter(Boolean)
    : [];
  const white_balance_note =
    typeof body.white_balance_note === 'string' ? body.white_balance_note.slice(0, 240) : null;

  if (!['warm', 'cool', 'neutral'].includes(detected_undertone)) {
    res.status(400).json({ error: 'Invalid detected_undertone.' });
    return;
  }
  if (!['good', 'mixed', 'poor'].includes(lighting_quality)) {
    res.status(400).json({ error: 'Invalid lighting_quality.' });
    return;
  }
  const rawConfidence = Number(body.confidence);
  if (!Number.isFinite(rawConfidence)) {
    res.status(400).json({ error: 'confidence must be a finite number.' });
    return;
  }
  const confidence = Math.max(0, Math.min(1, rawConfidence));

  const { data: log, error: logError } = await supabase
    .from('check_in_logs')
    .insert({
      detected_undertone,
      confidence,
      lighting_quality,
      detected_colors,
      white_balance_note,
    })
    .select('*')
    .single();

  if (logError) throw logError;

  const { data: profile, error: profError } = await supabase
    .from('user_profile')
    .select('*')
    .eq('id', 'default')
    .single();
  if (profError) throw profError;

  // Shared with the client's rolling-score calculator via `applyCheckInVote`
  // (see api/_undertone.ts) so the vote formula can't silently diverge.
  const { nextScores, nextAffinity, ignored } = applyCheckInVote(
    profile.undertone_scores as Record<string, number> | null | undefined,
    profile.color_affinity as Record<string, number> | null | undefined,
    {
      detected_undertone: detected_undertone as 'warm' | 'cool' | 'neutral',
      confidence,
      lighting_quality: lighting_quality as 'good' | 'mixed' | 'poor',
      detected_colors,
    }
  );

  let updatedProfile = profile;

  if (!ignored) {
    const { data: savedProfile, error: updateErr } = await supabase
      .from('user_profile')
      .update({
        undertone_scores: nextScores,
        color_affinity: nextAffinity,
        updated_at: new Date().toISOString(),
      })
      .eq('id', 'default')
      .select('*')
      .single();

    if (updateErr) throw updateErr;
    updatedProfile = savedProfile;
  }

  res.status(201).json({
    log,
    profile: updatedProfile,
    ignored,
  });
}
