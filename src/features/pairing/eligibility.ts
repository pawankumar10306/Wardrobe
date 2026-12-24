/**
 * Module 2: Eligibility & Hard Filter Module (Stage 1)
 *
 * Keeps hard filters intentionally minimal so lean wardrobes never collapse into
 * empty outfit feeds. Only structurally broken, unavailable, or extreme active-
 * weather mismatches are excluded here; formality and color jumps are pushed
 * into Stage 2 soft scoring.
 */

import { normalizeToken } from '../../lib/colors';
import type { Season, WardrobeItem } from '../../lib/types';
import { HEAVY_FABRICS } from './config';

export interface EligibilityOptions {
  /** Optional active weather/season mode for extreme mismatch veto only. */
  activeSeason?: Season | string | null;
}

export interface OutfitCandidateBase {
  top: WardrobeItem;
  bottom: WardrobeItem;
  layer?: WardrobeItem;
  eligibleFootwear: WardrobeItem[];
}

function isExtremeWeatherMismatch(item: WardrobeItem, activeSeason?: string | null): boolean {
  if (!activeSeason || activeSeason === 'all_season') return false;
  const active = normalizeToken(activeSeason);
  if (active !== 'summer') return false;

  const seasons = (item.season ?? []).map(normalizeToken);
  const fabric = normalizeToken(item.fabric);
  const sub = normalizeToken(item.sub_category);
  const isAllSeason = seasons.length === 0 || seasons.includes('all_season');

  if (isAllSeason) return false;

  const winterOnly = seasons.length > 0 && seasons.every((s) => s === 'winter');
  const heavyOuterwear =
    item.category === 'layer' &&
    (HEAVY_FABRICS.has(fabric) ||
      sub.includes('puffer') ||
      sub.includes('overcoat') ||
      sub.includes('parka') ||
      sub.includes('sweater') ||
      sub.includes('fleece'));

  return winterOnly && heavyOuterwear;
}

/**
 * Returns only owned items that are eligible for daily outfit generation,
 * optionally excluding extreme weather mismatches when a season mode is active.
 */
export function filterEligibleItems(
  items: WardrobeItem[],
  options: EligibilityOptions = {}
): WardrobeItem[] {
  return items.filter((item) => {
    // STRICT: exclude wishlist, archived, and any non-owned status
    if (item.status !== 'owned') return false;
    if (isExtremeWeatherMismatch(item, options.activeSeason)) return false;
    return true;
  });
}

/**
 * Stage 1 candidate generator.
 * Builds every structurally valid `(top, bottom, optional layer, eligibleFootwear[])`
 * combination without hard formality or color vetoes.
 */
export function buildCandidateBases(
  items: WardrobeItem[],
  options: EligibilityOptions = {}
): OutfitCandidateBase[] {
  const eligible = filterEligibleItems(items, options);
  const tops = eligible.filter((i) => i.category === 'top');
  const bottoms = eligible.filter((i) => i.category === 'bottom');
  const footwears = eligible.filter((i) => i.category === 'footwear');
  const layers = eligible.filter((i) => i.category === 'layer');

  if (tops.length === 0 || bottoms.length === 0) {
    return [];
  }

  const candidates: OutfitCandidateBase[] = [];

  for (const top of tops) {
    for (const bottom of bottoms) {
      // Pick the first compatible non-identical layer as optional overlay (never required)
      const layer = layers.find((l) => l.id !== top.id && l.id !== bottom.id);
      candidates.push({
        top,
        bottom,
        layer,
        eligibleFootwear: footwears,
      });
    }
  }

  return candidates;
}
