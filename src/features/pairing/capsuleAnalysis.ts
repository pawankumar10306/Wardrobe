/**
 * Module 5: Capsule & Gap Analysis Module (Separate from Daily Pairing)
 *
 * Runs strictly for the Buy tab and wardrobe-planning flows — never inside the
 * daily outfit generator loop. Evaluates cross-match density using the 3-3-3
 * Capsule Rule (3 tops × 3 bottoms × 3 shoes = 27 interoperable outfits) and
 * ranks candidate purchases by cost-per-new-outfit unlocked within budget.
 */

import type {
  CandidateUnlockReport,
  CapsuleCoverageReport,
  UndertoneScores,
  WardrobeItem,
} from '../../lib/types';
import { PAIRING_CONFIG } from './config';
import { filterEligibleItems } from './eligibility';
import { evaluateOutfit } from './ruleEvaluators';

function countViableCombinations(
  tops: WardrobeItem[],
  bottoms: WardrobeItem[],
  shoes: WardrobeItem[],
  undertoneScores: UndertoneScores,
  minScore: number
): {
  viableOutfits: number;
  topMatchCounts: Map<string, number>;
  bottomMatchCounts: Map<string, number>;
  shoeMatchCounts: Map<string, number>;
  totalScore: number;
} {
  let viableOutfits = 0;
  let totalScore = 0;
  const topMatchCounts = new Map<string, number>();
  const bottomMatchCounts = new Map<string, number>();
  const shoeMatchCounts = new Map<string, number>();

  for (const top of tops) {
    for (const bottom of bottoms) {
      if (shoes.length === 0) {
        const res = evaluateOutfit({ top, bottom, undertoneScores });
        if (res.normalizedScore >= minScore) {
          viableOutfits += 1;
          totalScore += res.score;
          topMatchCounts.set(top.id, (topMatchCounts.get(top.id) ?? 0) + 1);
          bottomMatchCounts.set(bottom.id, (bottomMatchCounts.get(bottom.id) ?? 0) + 1);
        }
        continue;
      }

      for (const shoe of shoes) {
        const res = evaluateOutfit({ top, bottom, footwear: shoe, undertoneScores });
        if (res.normalizedScore >= minScore) {
          viableOutfits += 1;
          totalScore += res.score;
          topMatchCounts.set(top.id, (topMatchCounts.get(top.id) ?? 0) + 1);
          bottomMatchCounts.set(bottom.id, (bottomMatchCounts.get(bottom.id) ?? 0) + 1);
          shoeMatchCounts.set(shoe.id, (shoeMatchCounts.get(shoe.id) ?? 0) + 1);
        }
      }
    }
  }

  return { viableOutfits, topMatchCounts, bottomMatchCounts, shoeMatchCounts, totalScore };
}

/**
 * Evaluates how close the user's owned wardrobe is to a cohesive 3-3-3
 * mini-capsule (3 tops × 3 bottoms × 3 shoes = 27 interoperable outfits).
 */
export function evaluateCapsuleCoverage(
  items: WardrobeItem[],
  undertoneScores: UndertoneScores,
  minScore: number = PAIRING_CONFIG.capsule.minOutfitScore
): CapsuleCoverageReport {
  const owned = filterEligibleItems(items);
  const tops = owned.filter((i) => i.category === 'top');
  const bottoms = owned.filter((i) => i.category === 'bottom');
  const shoes = owned.filter((i) => i.category === 'footwear');
  const { targetOutfits, minOpposingMatches, targetTops, targetBottoms, targetShoes } =
    PAIRING_CONFIG.capsule;

  const { viableOutfits, topMatchCounts, bottomMatchCounts, shoeMatchCounts } =
    countViableCombinations(tops, bottoms, shoes, undertoneScores, minScore);

  const qualifyingTops = tops.filter((t) => (topMatchCounts.get(t.id) ?? 0) >= minOpposingMatches).length;
  const qualifyingBottoms = bottoms.filter((b) => (bottomMatchCounts.get(b.id) ?? 0) >= minOpposingMatches).length;
  const qualifyingShoes = shoes.filter((s) => (shoeMatchCounts.get(s.id) ?? 0) >= minOpposingMatches).length;

  const cappedOutfits = Math.min(targetOutfits, viableOutfits);
  const completionPct = Math.round((cappedOutfits / targetOutfits) * 100);
  const isCapsuleComplete =
    qualifyingTops >= targetTops &&
    qualifyingBottoms >= targetBottoms &&
    qualifyingShoes >= targetShoes &&
    viableOutfits >= targetOutfits;

  return {
    ownedTops: tops.length,
    ownedBottoms: bottoms.length,
    ownedShoes: shoes.length,
    qualifyingTops,
    qualifyingBottoms,
    qualifyingShoes,
    viableOutfits,
    targetOutfits,
    completionPct,
    isCapsuleComplete,
  };
}

/**
 * Evaluates how many new viable complete outfits a prospective purchase unlocks
 * against existing owned wardrobe pieces, plus cost-per-new-outfit unlocked.
 */
export function evaluateCandidateUnlock(
  candidate: Partial<WardrobeItem> & Pick<WardrobeItem, 'category' | 'color'>,
  ownedItems: WardrobeItem[],
  undertoneScores: UndertoneScores,
  monthlyBudget: number = PAIRING_CONFIG.capsule.defaultMonthlyBudget,
  minScore: number = PAIRING_CONFIG.capsule.minOutfitScore
): CandidateUnlockReport {
  const owned = filterEligibleItems(ownedItems);
  const tops = owned.filter((i) => i.category === 'top');
  const bottoms = owned.filter((i) => i.category === 'bottom');
  const shoes = owned.filter((i) => i.category === 'footwear');

  const synthetic: WardrobeItem = {
    id: '__candidate__',
    name: candidate.name ?? 'Candidate Item',
    category: candidate.category,
    sub_category: candidate.sub_category ?? 'general',
    color: candidate.color,
    hex_color: candidate.hex_color ?? null,
    secondary_colors: candidate.secondary_colors ?? [],
    pattern: candidate.pattern ?? 'solid',
    fabric: candidate.fabric ?? null,
    season: candidate.season ?? ['all_season'],
    fit: candidate.fit ?? null,
    rise: candidate.rise ?? null,
    occasion: candidate.occasion?.length ? candidate.occasion : ['casual'],
    price: candidate.price ?? null,
    status: 'owned',
    created_at: new Date().toISOString(),
  };

  let newOutfitsUnlocked = 0;
  let scoreSum = 0;
  const opposingIds = new Set<string>();

  if (candidate.category === 'top') {
    for (const bottom of bottoms) {
      const shoeList = shoes.length > 0 ? shoes : [undefined];
      for (const shoe of shoeList) {
        const res = evaluateOutfit({ top: synthetic, bottom, footwear: shoe, undertoneScores });
        if (res.normalizedScore >= minScore) {
          newOutfitsUnlocked += 1;
          scoreSum += res.score;
          opposingIds.add(bottom.id);
        }
      }
    }
  } else if (candidate.category === 'bottom') {
    for (const top of tops) {
      const shoeList = shoes.length > 0 ? shoes : [undefined];
      for (const shoe of shoeList) {
        const res = evaluateOutfit({ top, bottom: synthetic, footwear: shoe, undertoneScores });
        if (res.normalizedScore >= minScore) {
          newOutfitsUnlocked += 1;
          scoreSum += res.score;
          opposingIds.add(top.id);
        }
      }
    }
  } else if (candidate.category === 'footwear') {
    for (const top of tops) {
      for (const bottom of bottoms) {
        const res = evaluateOutfit({ top, bottom, footwear: synthetic, undertoneScores });
        if (res.normalizedScore >= minScore) {
          newOutfitsUnlocked += 1;
          scoreSum += res.score;
          opposingIds.add(top.id);
          opposingIds.add(bottom.id);
        }
      }
    }
  } else {
    // layer: counts combinations enhanced with this outer layer
    for (const top of tops) {
      for (const bottom of bottoms) {
        const shoeList = shoes.length > 0 ? shoes : [undefined];
        for (const shoe of shoeList) {
          const res = evaluateOutfit({ top, bottom, layer: synthetic, footwear: shoe, undertoneScores });
          if (res.normalizedScore >= minScore) {
            newOutfitsUnlocked += 1;
            scoreSum += res.score;
            opposingIds.add(top.id);
          }
        }
      }
    }
  }

  const price = candidate.price && candidate.price > 0 ? candidate.price : null;
  const costPerNewOutfit =
    price !== null && newOutfitsUnlocked > 0
      ? Math.round(price / newOutfitsUnlocked)
      : null;

  return {
    newOutfitsUnlocked,
    averageOutfitScore: newOutfitsUnlocked > 0 ? Math.round(scoreSum / newOutfitsUnlocked) : 0,
    costPerNewOutfit,
    withinMonthlyBudget: price === null ? true : price <= monthlyBudget,
    clearsMinThreshold: opposingIds.size >= PAIRING_CONFIG.capsule.minOpposingMatches,
    opposingSlotMatches: opposingIds.size,
  };
}
