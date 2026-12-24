import type { VercelRequest, VercelResponse } from '@vercel/node';
import { verifyAppKey, handleCorsAndMethod } from './_auth.js';
import { getServiceSupabase } from './_supabase.js';
import { handleBootstrapGet, handleCreateItem, handlePatchItem, handleDeleteItem } from './_wardrobeItems.js';
import { handleCreateOutfit, handlePatchOutfit, handleDeleteOutfit } from './_wardrobeOutfits.js';
import { handlePatchProfile } from './_wardrobeProfile.js';
import { handleCheckin } from './_wardrobeCheckin.js';

/**
 * Thin dispatcher for all `/api/wardrobe` resources. CORS + auth run once here for
 * every branch below; the actual per-resource logic lives in the sibling `_wardrobe*`
 * modules so no single handler function grows into an unreviewable monolith.
 */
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
    if (req.method === 'GET') {
      await handleBootstrapGet(supabase, res);
      return;
    }

    if (req.method === 'POST') {
      if (resource === 'outfits') {
        await handleCreateOutfit(supabase, req, res);
      } else if (resource === 'checkin') {
        await handleCheckin(supabase, req, res);
      } else {
        await handleCreateItem(supabase, req, res);
      }
      return;
    }

    if (req.method === 'PATCH') {
      if (resource === 'outfits') {
        await handlePatchOutfit(supabase, req, res);
      } else if (resource === 'profile') {
        await handlePatchProfile(supabase, req, res);
      } else {
        await handlePatchItem(supabase, req, res);
      }
      return;
    }

    if (req.method === 'DELETE') {
      if (resource === 'outfits') {
        await handleDeleteOutfit(supabase, req, res);
      } else {
        await handleDeleteItem(supabase, req, res);
      }
      return;
    }
  } catch (err) {
    console.error('/api/wardrobe error:', err);
    res.status(500).json({ error: (err as Error).message || 'Database request failed.' });
  }
}
