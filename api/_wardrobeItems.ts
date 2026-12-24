import crypto from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { SupabaseClient } from '@supabase/supabase-js';
import { STORAGE_BUCKET, attachSignedUrls } from './_supabase.js';
import { stripDataUrlPrefix } from './_gemini.js';
import {
  normalizeColor,
  normalizeToken,
  sanitizeSecondaryColors,
  sanitizeSeasonArray,
} from './_normalize.js';
import {
  MAX_UPLOAD_BYTES,
  normalizeMime,
  parseNullableDate,
  parseOptionalText,
  parseStatus,
} from './_wardrobeHelpers.js';

/** GET: full app bootstrap state (profile + items w/ signed URLs + recent check-ins + saved outfits). */
export async function handleBootstrapGet(supabase: SupabaseClient, res: VercelResponse) {
  const [profileRes, itemsRes, checkInsRes, outfitsRes] = await Promise.all([
    supabase.from('user_profile').select('*').eq('id', 'default').single(),
    supabase.from('wardrobe_items').select('*').order('created_at', { ascending: false }),
    supabase.from('check_in_logs').select('*').order('created_at', { ascending: false }).limit(10),
    supabase.from('saved_outfits').select('*').order('created_at', { ascending: false }),
  ]);

  if (profileRes.error && profileRes.error.code !== 'PGRST116') {
    throw profileRes.error;
  }
  if (itemsRes.error) throw itemsRes.error;
  if (checkInsRes.error) throw checkInsRes.error;
  if (outfitsRes.error) {
    console.warn('/api/wardrobe: saved_outfits query skipped:', outfitsRes.error.message);
  }

  let profile = profileRes.data;
  if (!profile) {
    const inserted = await supabase.from('user_profile').insert({ id: 'default' }).select('*').single();
    if (inserted.error) throw inserted.error;
    profile = inserted.data;
  }

  const signedItems = await attachSignedUrls(supabase, itemsRes.data ?? []);

  res.status(200).json({
    profile,
    items: signedItems,
    recentCheckIns: checkInsRes.data ?? [],
    savedOutfits: outfitsRes.error ? [] : (outfitsRes.data ?? []),
  });
}

/** POST (resource=items, default): create a wardrobe item. */
export async function handleCreateItem(
  supabase: SupabaseClient,
  req: VercelRequest,
  res: VercelResponse
) {
  const body = (req.body ?? {}) as Record<string, unknown>;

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
    const { mime, ext } = normalizeMime(typeof body.mimeType === 'string' ? body.mimeType : undefined);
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
    rawInseam !== undefined && rawInseam !== null && rawInseam !== '' ? Number(rawInseam) : null;
  const rawPrice = body.price;
  const price =
    rawPrice !== undefined && rawPrice !== null && rawPrice !== '' ? Math.round(Number(rawPrice)) : null;

  const rawHex = typeof body.hex_color === 'string' ? body.hex_color.trim() : '';
  const hex_color = /^#[0-9a-fA-F]{6}$/.test(rawHex) ? rawHex.toUpperCase() : null;

  const primaryColor = normalizeColor(
    typeof body.color === 'string' && body.color.trim() ? body.color : 'neutral'
  );
  const secondary_colors = sanitizeSecondaryColors(body.secondary_colors, primaryColor);
  const rawTimesWorn = body.times_worn;
  const times_worn =
    rawTimesWorn !== undefined && rawTimesWorn !== null && rawTimesWorn !== ''
      ? Math.max(0, Math.round(Number(rawTimesWorn)))
      : 0;

  const { data: created, error: insertErr } = await supabase
    .from('wardrobe_items')
    .insert({
      name: name.slice(0, 120),
      category,
      sub_category:
        typeof body.sub_category === 'string' && body.sub_category.trim()
          ? normalizeToken(body.sub_category)
          : 'general',
      color: primaryColor,
      secondary_colors,
      hex_color,
      pattern:
        typeof body.pattern === 'string' && body.pattern.trim() ? normalizeToken(body.pattern) : null,
      fabric: parseOptionalText(body.fabric, 60)?.toLowerCase() ?? null,
      season: sanitizeSeasonArray(body.season),
      fit: typeof body.fit === 'string' && body.fit.trim() ? normalizeToken(body.fit) : null,
      rise: typeof body.rise === 'string' && body.rise.trim() ? normalizeToken(body.rise) : null,
      inseam_in: Number.isFinite(inseam_in) ? inseam_in : null,
      is_hemmed: Boolean(body.is_hemmed),
      brand: parseOptionalText(body.brand, 80),
      size: parseOptionalText(body.size, 24),
      purchase_date: parseNullableDate(body.purchase_date),
      notes: parseOptionalText(body.notes, 500),
      occasion:
        Array.isArray(body.occasion) && body.occasion.length > 0
          ? body.occasion.map((o) => normalizeToken(String(o))).filter(Boolean)
          : ['casual'],
      image_url: externalImageUrl,
      storage_path: storagePath,
      active_image: 'original',
      source_url:
        typeof body.source_url === 'string' && /^https?:\/\//i.test(body.source_url)
          ? body.source_url
          : null,
      price: Number.isFinite(price) ? price : null,
      times_worn: Number.isFinite(times_worn) ? times_worn : 0,
      status: parseStatus(body.status),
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
}

/** PATCH (resource=items, default): update a wardrobe item, optionally replacing its photo. */
export async function handlePatchItem(
  supabase: SupabaseClient,
  req: VercelRequest,
  res: VercelResponse
) {
  const body = (req.body ?? {}) as Record<string, unknown>;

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
    'pattern',
    'fabric',
    'season',
    'fit',
    'rise',
    'inseam_in',
    'is_hemmed',
    'brand',
    'size',
    'purchase_date',
    'notes',
    'occasion',
    'price',
    'active_image',
    'times_worn',
    'last_worn_at',
    'status',
  ];
  const patch: Record<string, unknown> = {};
  for (const key of allowedKeys) {
    if (body[key] !== undefined) {
      patch[key] = body[key];
    }
  }

  if (typeof patch.name === 'string') patch.name = patch.name.trim().slice(0, 120);
  if (typeof patch.sub_category === 'string') patch.sub_category = normalizeToken(patch.sub_category);
  if (typeof patch.color === 'string') patch.color = normalizeColor(patch.color);
  if (typeof patch.pattern === 'string') patch.pattern = patch.pattern.trim() ? normalizeToken(patch.pattern) : null;
  if (typeof patch.fabric === 'string') patch.fabric = parseOptionalText(patch.fabric, 60)?.toLowerCase() ?? null;
  if (patch.season !== undefined) patch.season = sanitizeSeasonArray(patch.season);
  if (typeof patch.fit === 'string') patch.fit = patch.fit.trim() ? normalizeToken(patch.fit) : null;
  if (typeof patch.rise === 'string') patch.rise = patch.rise.trim() ? normalizeToken(patch.rise) : null;
  if (patch.is_hemmed !== undefined) patch.is_hemmed = Boolean(patch.is_hemmed);
  if (patch.brand !== undefined) patch.brand = parseOptionalText(patch.brand, 80);
  if (patch.size !== undefined) patch.size = parseOptionalText(patch.size, 24);
  if (patch.purchase_date !== undefined) patch.purchase_date = parseNullableDate(patch.purchase_date);
  if (patch.notes !== undefined) patch.notes = parseOptionalText(patch.notes, 500);
  if (Array.isArray(patch.occasion)) {
    patch.occasion = patch.occasion.map((o) => normalizeToken(String(o))).filter(Boolean);
  }
  if (patch.active_image !== undefined) {
    patch.active_image = patch.active_image === 'neat' ? 'neat' : 'original';
  }
  if (patch.status !== undefined) {
    patch.status = parseStatus(patch.status);
  }
  if (patch.times_worn !== undefined) {
    const n = Number(patch.times_worn);
    patch.times_worn = Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
  }

  if (body.logWear === true) {
    // Atomic-from-the-client's-perspective increment: read the current count at
    // request time instead of trusting a client-computed absolute value, so two
    // rapid wear-log taps can't both apply on top of the same stale snapshot.
    const { data: current, error: fetchErr } = await supabase
      .from('wardrobe_items')
      .select('times_worn')
      .eq('id', id)
      .single();
    if (fetchErr) throw fetchErr;
    patch.times_worn = (Number(current?.times_worn) || 0) + 1;
    patch.last_worn_at = new Date().toISOString();
  }

  let newStoragePath: string | null = null;
  let oldStoragePathToRemove: string | null = null;

  if (typeof body.imageBase64 === 'string' && body.imageBase64.length > 0) {
    const cleanB64 = stripDataUrlPrefix(body.imageBase64);
    const buffer = Buffer.from(cleanB64, 'base64');
    if (buffer.length > MAX_UPLOAD_BYTES) {
      res.status(413).json({
        error: `Image exceeds ${MAX_UPLOAD_BYTES / 1024} KB limit after compression.`,
      });
      return;
    }
    const { mime, ext } = normalizeMime(typeof body.mimeType === 'string' ? body.mimeType : undefined);
    newStoragePath = `items/${crypto.randomUUID()}.${ext}`;

    const { error: uploadErr } = await supabase.storage
      .from(STORAGE_BUCKET)
      .upload(newStoragePath, buffer, {
        contentType: mime,
        upsert: false,
        cacheControl: '3600',
      });
    if (uploadErr) throw uploadErr;

    const { data: currentRow } = await supabase
      .from('wardrobe_items')
      .select('storage_path')
      .eq('id', id)
      .single();
    oldStoragePathToRemove = typeof currentRow?.storage_path === 'string' ? currentRow.storage_path : null;

    patch.storage_path = newStoragePath;
    patch.image_url = null;
    // Reset neat preview when the underlying original photo changes
    patch.active_image = 'original';
  }

  if (patch.secondary_colors !== undefined) {
    let primaryForDedupe = typeof patch.color === 'string' ? patch.color : '';
    if (!primaryForDedupe) {
      const { data: current } = await supabase.from('wardrobe_items').select('color').eq('id', id).single();
      primaryForDedupe = typeof current?.color === 'string' ? current.color : '';
    }
    patch.secondary_colors = sanitizeSecondaryColors(patch.secondary_colors, primaryForDedupe);
  }

  const { data: updated, error } = await supabase
    .from('wardrobe_items')
    .update(patch)
    .eq('id', id)
    .select('*')
    .single();
  if (error) {
    if (newStoragePath) {
      await supabase.storage.from(STORAGE_BUCKET).remove([newStoragePath]).catch(() => {});
    }
    throw error;
  }

  if (oldStoragePathToRemove) {
    await supabase.storage.from(STORAGE_BUCKET).remove([oldStoragePathToRemove]).catch(() => {});
  }

  const [withSigned] = await attachSignedUrls(supabase, [updated]);
  res.status(200).json({ item: withSigned });
}

/** DELETE (resource=items, default): remove a wardrobe item + its private storage cutouts. */
export async function handleDeleteItem(
  supabase: SupabaseClient,
  req: VercelRequest,
  res: VercelResponse
) {
  const id = typeof req.query.id === 'string' ? req.query.id : '';
  if (!id) {
    res.status(400).json({ error: 'Query param id is required.' });
    return;
  }

  const { data: existing, error: fetchErr } = await supabase
    .from('wardrobe_items')
    .select('id, storage_path, neat_storage_path')
    .eq('id', id)
    .single();
  if (fetchErr) throw fetchErr;

  const pathsToDelete = [existing?.storage_path, existing?.neat_storage_path].filter(
    (p): p is string => typeof p === 'string' && p.length > 0
  );
  const storageDelete =
    pathsToDelete.length > 0
      ? supabase.storage.from(STORAGE_BUCKET).remove(pathsToDelete)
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
