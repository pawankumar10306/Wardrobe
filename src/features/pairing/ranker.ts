/**
 * Module 4: Ranking, Footwear Selection & Rotation Module (Stage 3)
 *
 * - Scores ALL owned, eligible footwear options for each `(top, bottom, layer?)`
 *   tuple instead of defaulting to `footwear[0]`.
 * - Retains runner-up shoes in `alternateFootwear` for a "Swap Shoes" UI action.
 * - Applies a lightweight feed diversity pass so top recommendations don't repeat
 *   the same top or bottom card after card.
 */

import type { OutfitSuggestion, UndertoneScores, WardrobeItem } from '../../lib/types';
import { PAIRING_CONFIG } from './config';
import { buildCandidateBases, type EligibilityOptions } from './eligibility';
import { evaluateOutfit } from './ruleEvaluators';

export interface RankOutfitsOptions extends EligibilityOptions {
  occasionFilter?: string;
  limit?: number;
  colorAffinity?: Record<string, number>;
  now?: Date;
}

/**
 * Lightweight feed diversity pass: prioritizes picking cards whose top/bottom
 * wasn't just shown, while preserving high-scoring options on lean wardrobes.
 */
function diversifySuggestions(sorted: OutfitSuggestion[], limit: number): OutfitSuggestion[] {
  if (sorted.length <= 2) return sorted.slice(0, limit);

  const selected: OutfitSuggestion[] = [];
  const remaining = [...sorted];
  const topCounts = new Map<string, number>();
  const bottomCounts = new Map<string, number>();
  const { maxOccurrencesPerTop, maxOccurrencesPerBottom } = PAIRING_CONFIG.diversity;

  while (selected.length < limit && remaining.length > 0) {
    const prev = selected[selected.length - 1];

    // Prefer an item that doesn't repeat the immediately preceding top/bottom and stays under occurrence cap
    let pickIdx = remaining.findIndex((cand) => {
      const sameTopAsPrev = prev ? cand.top.id === prev.top.id : false;
      const sameBottomAsPrev = prev ? cand.bottom.id === prev.bottom.id : false;
      const topUsed = topCounts.get(cand.top.id) ?? 0;
      const bottomUsed = bottomCounts.get(cand.bottom.id) ?? 0;
      return !sameTopAsPrev && !sameBottomAsPrev && topUsed < maxOccurrencesPerTop && bottomUsed < maxOccurrencesPerBottom;
    });

    // Relax: allow repeating bottom/top if different from previous card
    if (pickIdx === -1 && prev) {
      pickIdx = remaining.findIndex(
        (cand) => cand.top.id !== prev.top.id || cand.bottom.id !== prev.bottom.id
      );
    }

    // Fail-open: take highest remaining score on very small wardrobes
    if (pickIdx === -1) pickIdx = 0;

    const [chosen] = remaining.splice(pickIdx, 1);
    selected.push(chosen);
    topCounts.set(chosen.top.id, (topCounts.get(chosen.top.id) ?? 0) + 1);
    bottomCounts.set(chosen.bottom.id, (bottomCounts.get(chosen.bottom.id) ?? 0) + 1);
  }

  return selected;
}

/**
 * Generates ranked, explainable, diversified outfit suggestions using the
 * 3-stage pipeline (Hard Filters -> Weighted Normalized Scoring -> Best Shoe & Diversity).
 */
export function rankOutfits(
  items: WardrobeItem[],
  undertoneScores: UndertoneScores,
  options: RankOutfitsOptions = {}
): OutfitSuggestion[] {
  const {
    occasionFilter = 'all',
    limit = 12,
    activeSeason,
    colorAffinity,
    now,
  } = options;

  const candidates = buildCandidateBases(items, { activeSeason });
  if (candidates.length === 0) return [];

  const suggestions: OutfitSuggestion[] = [];

  for (const base of candidates) {
    const { top, bottom, layer, eligibleFootwear } = base;

    if (eligibleFootwear.length === 0) {
      const evaluated = evaluateOutfit({
        top,
        bottom,
        layer,
        footwear: undefined,
        undertoneScores,
        colorAffinity,
        targetOccasion: occasionFilter,
        activeSeason,
        now,
      });

      suggestions.push({
        id: `${top.id}-${bottom.id}-none`,
        top,
        bottom,
        layer,
        footwear: undefined,
        alternateFootwear: [],
        score: evaluated.score,
        normalizedScore: evaluated.normalizedScore,
        baseScore: evaluated.baseScore,
        undertoneBoostPct: evaluated.undertoneBoostPct,
        breakdown: evaluated.breakdown,
        tags: evaluated.tags,
        reasons: evaluated.reasons,
      });
      continue;
    }

    // Score EVERY eligible shoe and pick the highest-scoring default
    const scoredShoes = eligibleFootwear
      .map((shoe) => ({
        shoe,
        evaluated: evaluateOutfit({
          top,
          bottom,
          layer,
          footwear: shoe,
          undertoneScores,
          colorAffinity,
          targetOccasion: occasionFilter,
          activeSeason,
          now,
        }),
      }))
      .sort((a, b) => {
        if (b.evaluated.normalizedScore !== a.evaluated.normalizedScore) {
          return b.evaluated.normalizedScore - a.evaluated.normalizedScore;
        }
        return b.evaluated.baseScore - a.evaluated.baseScore;
      });

    const best = scoredShoes[0];
    const alternates = scoredShoes.slice(1).map((s) => s.shoe);
    const shoeOptions = scoredShoes.map((s) => ({
      footwear: s.shoe,
      score: s.evaluated.score,
      normalizedScore: s.evaluated.normalizedScore,
      baseScore: s.evaluated.baseScore,
      undertoneBoostPct: s.evaluated.undertoneBoostPct,
      breakdown: s.evaluated.breakdown,
      tags: s.evaluated.tags,
      reasons: s.evaluated.reasons,
    }));

    suggestions.push({
      id: `${top.id}-${bottom.id}-${best.shoe.id}`,
      top,
      bottom,
      layer,
      footwear: best.shoe,
      alternateFootwear: alternates,
      shoeOptions,
      score: best.evaluated.score,
      normalizedScore: best.evaluated.normalizedScore,
      baseScore: best.evaluated.baseScore,
      undertoneBoostPct: best.evaluated.undertoneBoostPct,
      breakdown: best.evaluated.breakdown,
      tags: best.evaluated.tags,
      reasons: best.evaluated.reasons,
    });
  }

  suggestions.sort((a, b) => {
    const normDiff = (b.normalizedScore ?? b.score / 100) - (a.normalizedScore ?? a.score / 100);
    if (normDiff !== 0) return normDiff;
    return b.baseScore - a.baseScore;
  });

  return diversifySuggestions(suggestions, limit);
}
