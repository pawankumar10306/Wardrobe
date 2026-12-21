import crypto from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { verifyAppKey, handleCorsAndMethod } from './_auth.js';
import { getServiceSupabase, STORAGE_BUCKET, attachSignedUrls } from './_supabase.js';
import { stripDataUrlPrefix } from './_gemini.js';

const MAX_UPLOAD_BYTES = 500 * 1024; // 500 KB strict safety cap (target is 40-100 KB WebP)

function normalizeMime(mime?: string): { mime: string; ext: string } {
  if (mime === 'image/jpeg') return { mime: 'image/jpeg', ext: 'jpg' };
  if (mime === 'image/png') return { mime: 'image/png', ext: 'png' };
  return { mime: 'image/webp', ext: 'webp' };
}

function sanitizeSecondaryColors(raw: unknown, primaryColor: string): string[] {
  if (!Array.isArray(raw)) return [];
  const primary = primaryColor.toLowerCase().trim();
  const seen = new Set<string>([primary]);
  const out: string[] = [];
  for (const entry of raw) {
    const c = String(entry ?? '').toLowerCase().trim().replace(/[-\s]+/g, '_');
    if (c && !seen.has(c)) {
      seen.add(c);
      out.push(c);
      if (out.length >= 3) break;
    }
  }
  return out;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!handleCorsAndMethod(req, res, ['GET', 'POST', 'PATCH', 'DELETE'])) return;
  if (!verifyAppKey(req, res)) return;

  let supabase;
  try {
    supabase = getServiceSupabase();
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
    return;
  }

  const resource = typeof req.query.resource === 'string' ? req.query.resource : 'items';

  try {
    // -----------------------------------------------------------------------
    // GET: Full app bootstrap state (profile + items w/ signed URLs + recent check-ins)
    // -----------------------------------------------------------------------
    if (req.method === 'GET') {
      const [profileRes, itemsRes, checkInsRes] = await Promise.all([
        supabase.from('user_profile').select('*').eq('id', 'default').single(),
        supabase.from('wardrobe_items').select('*').order('created_at', { ascending: false }),
        supabase
          .from('check_in_logs')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(10),
      ]);

      if (profileRes.error && profileRes.error.code !== 'PGRST116') {
        throw profileRes.error;
      }
      if (itemsRes.error) throw itemsRes.error;
      if (checkInsRes.error) throw checkInsRes.error;

      let profile = profileRes.data;
      if (!profile) {
        const inserted = await supabase
          .from('user_profile')
          .insert({ id: 'default' })
          .select('*')
          .single();
        if (inserted.error) throw inserted.error;
        profile = inserted.data;
      }

      const signedItems = await attachSignedUrls(supabase, itemsRes.data ?? []);

      res.status(200).json({
        profile,
        items: signedItems,
        recentCheckIns: checkInsRes.data ?? [],
      });
      return;
    }

    // -----------------------------------------------------------------------
    // POST: Create wardrobe item OR log a daily check-in
    // -----------------------------------------------------------------------
    if (req.method === 'POST') {
      const body = (req.body ?? {}) as Record<string, unknown>;

      if (resource === 'checkin') {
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

        // Rule: ignore poor-lighting shots in undertone_scores (kept inline inside api/wardrobe.ts
        // to avoid cross-directory api -> src bundling issues on Vercel).
        let updatedProfile = profile;
        let ignored = false;

        if (lighting_quality === 'poor') {
          ignored = true;
        } else {
          const prevScores = (profile.undertone_scores ?? {
            warm: 0,
            cool: 0,
            neutral: 0,
            sample_count: 0,
          }) as Record<string, number>;

          const nextScores = {
            warm: Number(prevScores.warm ?? 0),
            cool: Number(prevScores.cool ?? 0),
            neutral: Number(prevScores.neutral ?? 0),
            sample_count: Number(prevScores.sample_count ?? 0) + 1,
          };
          nextScores[detected_undertone as 'warm' | 'cool' | 'neutral'] = Number(
            (nextScores[detected_undertone as 'warm' | 'cool' | 'neutral'] + confidence).toFixed(2)
          );

          const nextAffinity = { ...((profile.color_affinity ?? {}) as Record<string, number>) };
          for (const color of detected_colors) {
            nextAffinity[color] = Number(nextAffinity[color] ?? 0) + 1;
          }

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
        return;
      }

      // Create wardrobe item
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const category = String(body.category ?? '');
      if (!name) {
        res.status(400).json({ error: 'Item name is required.' });
        return;
      }
      if (!['top', 'bottom', 'footwear', 'layer'].includes(category)) {
        res.status(400).json({ error: 'Invalid category.' });
        return;
      }

      let storagePath: string | null = null;
      let externalImageUrl: string | null =
        typeof body.image_url === 'string' && /^https?:\/\//i.test(body.image_url)
          ? body.image_url
          : null;

      if (typeof body.imageBase64 === 'string' && body.imageBase64.length > 0) {
        const cleanB64 = stripDataUrlPrefix(body.imageBase64);
        const buffer = Buffer.from(cleanB64, 'base64');
        if (buffer.length > MAX_UPLOAD_BYTES) {
          res.status(413).json({
            error: `Image exceeds ${MAX_UPLOAD_BYTES / 1024} KB limit after compression.`,
          });
          return;
        }
        const { mime, ext } = normalizeMime(
          typeof body.mimeType === 'string' ? body.mimeType : undefined
        );
        storagePath = `items/${crypto.randomUUID()}.${ext}`;

        const { error: uploadErr } = await supabase.storage
          .from(STORAGE_BUCKET)
          .upload(storagePath, buffer, {
            contentType: mime,
            upsert: false,
            cacheControl: '3600',
          });

        if (uploadErr) throw uploadErr;
        externalImageUrl = null;
      }

      const rawInseam = body.inseam_in;
      const inseam_in =
        rawInseam !== undefined && rawInseam !== null && rawInseam !== ''
          ? Number(rawInseam)
          : null;
      const rawPrice = body.price;
      const price =
        rawPrice !== undefined && rawPrice !== null && rawPrice !== ''
          ? Math.round(Number(rawPrice))
          : null;

      const rawHex = typeof body.hex_color === 'string' ? body.hex_color.trim() : '';
      const hex_color = /^#[0-9a-fA-F]{6}$/.test(rawHex) ? rawHex.toUpperCase() : null;

      const primaryColor =
        typeof body.color === 'string' && body.color.trim()
          ? body.color.trim().toLowerCase()
          : 'neutral';
      const secondary_colors = sanitizeSecondaryColors(body.secondary_colors, primaryColor);

      const { data: created, error: insertErr } = await supabase
        .from('wardrobe_items')
        .insert({
          name: name.slice(0, 120),
          category,
          sub_category:
            typeof body.sub_category === 'string' && body.sub_category.trim()
              ? body.sub_category.trim().toLowerCase()
              : 'general',
          color: primaryColor,
          secondary_colors,
          hex_color,
          fit: typeof body.fit === 'string' && body.fit.trim() ? body.fit.trim().toLowerCase() : null,
          rise:
            typeof body.rise === 'string' && body.rise.trim() ? body.rise.trim().toLowerCase() : null,
          inseam_in: Number.isFinite(inseam_in) ? inseam_in : null,
          occasion:
            Array.isArray(body.occasion) && body.occasion.length > 0
              ? body.occasion.map((o) => String(o).toLowerCase().trim())
              : ['casual'],
          image_url: externalImageUrl,
          storage_path: storagePath,
          source_url:
            typeof body.source_url === 'string' && /^https?:\/\//i.test(body.source_url)
              ? body.source_url
              : null,
          price: Number.isFinite(price) ? price : null,
          status: body.status === 'wishlist' ? 'wishlist' : 'owned',
        })
        .select('*')
        .single();

      if (insertErr) {
        // Insert failed after the blob was already uploaded — remove it so it doesn't
        // orphan in storage (the client will retry and re-upload under a fresh path).
        if (storagePath) {
          await supabase.storage.from(STORAGE_BUCKET).remove([storagePath]).catch(() => {});
        }
        throw insertErr;
      }

      const [withSigned] = await attachSignedUrls(supabase, [created]);
      res.status(201).json({ item: withSigned });
      return;
    }

    // -----------------------------------------------------------------------
    // PATCH: Update wardrobe item OR user profile
    // -----------------------------------------------------------------------
    if (req.method === 'PATCH') {
      const body = (req.body ?? {}) as Record<string, unknown>;

      if (resource === 'profile') {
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
        return;
      }

      const id = typeof body.id === 'string' ? body.id : '';
      if (!id) {
        res.status(400).json({ error: 'Item id is required.' });
        return;
      }

      const allowedKeys = [
        'name',
        'category',
        'sub_category',
        'color',
        'secondary_colors',
        'hex_color',
        'fit',
        'rise',
        'inseam_in',
        'occasion',
        'price',
        'status',
      ];
      const patch: Record<string, unknown> = {};
      for (const key of allowedKeys) {
        if (body[key] !== undefined) {
          patch[key] = body[key];
        }
      }
      if (patch.secondary_colors !== undefined) {
        patch.secondary_colors = sanitizeSecondaryColors(
          patch.secondary_colors,
          typeof patch.color === 'string' ? patch.color : ''
        );
      }

      const { data: updated, error } = await supabase
        .from('wardrobe_items')
        .update(patch)
        .eq('id', id)
        .select('*')
        .single();
      if (error) throw error;

      const [withSigned] = await attachSignedUrls(supabase, [updated]);
      res.status(200).json({ item: withSigned });
      return;
    }

    // -----------------------------------------------------------------------
    // DELETE: Remove wardrobe item + its private storage cutout
    // -----------------------------------------------------------------------
    if (req.method === 'DELETE') {
      const id = typeof req.query.id === 'string' ? req.query.id : '';
      if (!id) {
        res.status(400).json({ error: 'Query param id is required.' });
        return;
      }

      const { data: existing, error: fetchErr } = await supabase
        .from('wardrobe_items')
        .select('id, storage_path')
        .eq('id', id)
        .single();
      if (fetchErr) throw fetchErr;

      const storageDelete = existing?.storage_path
        ? supabase.storage.from(STORAGE_BUCKET).remove([existing.storage_path])
        : Promise.resolve({ error: null });
      const rowDelete = supabase.from('wardrobe_items').delete().eq('id', id);

      const [storageResult, delResult] = await Promise.all([storageDelete, rowDelete]);
      if (delResult.error) throw delResult.error;
      if (storageResult.error) {
        // Row is gone either way; just surface that the blob may be orphaned.
        console.error('/api/wardrobe: failed to remove storage object on delete:', storageResult.error);
      }

      res.status(200).json({ deleted: true, id });
    }
  } catch (err) {
    console.error('/api/wardrobe error:', err);
    res.status(500).json({ error: (err as Error).message || 'Database request failed.' });
  }
}
