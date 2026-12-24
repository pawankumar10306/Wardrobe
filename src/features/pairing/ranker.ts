/**
 * Module 4: Ranking, Footwear Selection & Rotation Module (Stage 3)
 *
 * - Scores ALL owned, eligible footwear options for each `(top, bottom, layer?)`
 *   tuple instead of defaulting to `footwear[0]`.
 * - Only attaches an optional layer when it is genuinely compatible (season,
 *   formality, pattern, color) and actually strengthens or matches the look —
 *   never blindly on every outfit card.
 * - Keeps viable runner-up shoes in the feed when they score close to the best
 *   shoe, and diversifies across top, bottom, AND footwear.
 * - Retains full per-shoe evaluations in `shoeOptions` for live "Swap Shoes" UI.
 */

import type { OutfitShoeOption, OutfitSuggestion, UndertoneScores, WardrobeItem } from '../../lib/types';
import { classifyGarmentColor } from './colorClassifier';
import { PAIRING_CONFIG } from './config';
import { buildCandidateBases, type EligibilityOptions } from './eligibility';
import {
  evaluateOccasionFormality,
  evaluateOutfit,
  evaluatePatternBalance,
  evaluateSeasonFabric,
} from './ruleEvaluators';

export interface RankOutfitsOptions extends EligibilityOptions {
  occasionFilter?: string;
  limit?: number;
  colorAffinity?: Record<string, number>;
  now?: Date;
}

/** Max score gap below the best shoe for a runner-up shoe to also appear as its own card. */
const RUNNER_UP_SHOE_MAX_GAP = 0.08;
const RUNNER_UP_SHOE_MIN_SCORE = 0.72;

/** `alternateFootwear` is always every option besides the active one — derive it from
 * `shoeOptions` in one place instead of hand-rolling it at each call site. */
function alternatesFrom(options: OutfitShoeOption[]): WardrobeItem[] {
  return options.slice(1).map((o) => o.footwear);
}

/**
 * Checks whether an optional outer layer is genuinely compatible with the base
 * `(top, bottom)` outfit before attaching it.
 */
function pickCompatibleLayer(
  top: WardrobeItem,
  bottom: WardrobeItem,
  eligibleLayers: WardrobeItem[],
  activeSeason?: string | null,
  targetOccasion?: string
): WardrobeItem | undefined {
  if (eligibleLayers.length === 0) return undefined;
  // Never auto-suggest outerwear during summer filter
  if (activeSeason === 'summer') return undefined;

  const cTop = classifyGarmentColor(top.color, top.hex_color);
  const cfg = PAIRING_CONFIG.layerPick;

  let bestLayer: WardrobeItem | undefined;
  let bestFit = -1;

  for (const layer of eligibleLayers) {
    const cLayer = classifyGarmentColor(layer.color, layer.hex_color);

    // Avoid repeating the exact same color as the top on a layer
    if (cLayer.token !== 'neutral' && cLayer.token === cTop.token) continue;
    // Prefer neutral or restrained layering pieces
    if (!cLayer.isNeutral && activeSeason !== 'winter') continue;

    // Match the occasion-aware formality score used by the real scoring path
    // (scoreShoesForLayer -> evaluateOutfit) so the "best layer" pick is never
    // inconsistent with the score that decides whether to actually use it.
    const formality = evaluateOccasionFormality([top, bottom, layer], targetOccasion);
    if (formality.score < cfg.minFormality) continue;

    const season = evaluateSeasonFabric([top, bottom, layer], activeSeason);
    if (season.score < cfg.minSeason) continue;

    const pattern = evaluatePatternBalance([top, bottom, layer]);
    if (pattern.score < cfg.minPattern) continue;

    const layerFit =
      formality.score * cfg.formalityWeight +
      season.score * cfg.seasonWeight +
      pattern.score * cfg.patternWeight;
    if (layerFit > bestFit) {
      bestFit = layerFit;
      bestLayer = layer;
    }
  }

  return bestLayer;
}

/** Relative penalty weights for the single-pass diversity selection below. */
const DIVERSITY_CAP_PENALTY = 1000; // effectively excludes a candidate that breaks a hard cap
const DIVERSITY_REPEAT_SLOT_PENALTY = 10; // repeats the previous card's top or bottom
const DIVERSITY_REPEAT_SHOE_PENALTY = 1; // repeats the previous card's shoe, or an already-used one

/**
 * Lightweight feed diversity pass: spreads top picks across distinct tops,
 * bottoms, AND footwear while failing open on lean wardrobes. Scores every
 * remaining candidate by how much variety it adds and always takes the
 * lowest-penalty one, so there's a single ranked choice per iteration instead
 * of a cascade of "relax the constraint and try again" passes.
 */
function diversifySuggestions(sorted: OutfitSuggestion[], limit: number): OutfitSuggestion[] {
  if (sorted.length <= 2) return sorted.slice(0, limit);

  const selected: OutfitSuggestion[] = [];
  const remaining = [...sorted];
  const topCounts = new Map<string, number>();
  const bottomCounts = new Map<string, number>();
  const shoeCounts = new Map<string, number>();
  const seenComboBase = new Set<string>();
  const { maxOccurrencesPerTop, maxOccurrencesPerBottom } = PAIRING_CONFIG.diversity;

  while (selected.length < limit && remaining.length > 0) {
    const prev = selected[selected.length - 1];

    let bestIdx = 0;
    let bestPenalty = Infinity;
    for (let i = 0; i < remaining.length; i += 1) {
      const cand = remaining[i];
      const topUsed = topCounts.get(cand.top.id) ?? 0;
      const bottomUsed = bottomCounts.get(cand.bottom.id) ?? 0;
      const shoeUsed = cand.footwear ? shoeCounts.get(cand.footwear.id) ?? 0 : 0;

      let penalty = 0;
      if (prev) {
        if (cand.top.id === prev.top.id) penalty += DIVERSITY_REPEAT_SLOT_PENALTY;
        if (cand.bottom.id === prev.bottom.id) penalty += DIVERSITY_REPEAT_SLOT_PENALTY;
        if (cand.footwear && prev.footwear && cand.footwear.id === prev.footwear.id) {
          penalty += DIVERSITY_REPEAT_SHOE_PENALTY;
        }
      }
      if (topUsed >= maxOccurrencesPerTop) penalty += DIVERSITY_CAP_PENALTY;
      if (bottomUsed >= maxOccurrencesPerBottom) penalty += DIVERSITY_CAP_PENALTY;
      if (seenComboBase.has(`${cand.top.id}-${cand.bottom.id}`)) penalty += DIVERSITY_CAP_PENALTY;
      // Nudge toward under-represented footwear so the feed doesn't lean on one shoe.
      penalty += shoeUsed * DIVERSITY_REPEAT_SHOE_PENALTY;

      if (penalty < bestPenalty) {
        bestPenalty = penalty;
        bestIdx = i;
      }
    }

    const [chosen] = remaining.splice(bestIdx, 1);
    selected.push(chosen);
    topCounts.set(chosen.top.id, (topCounts.get(chosen.top.id) ?? 0) + 1);
    bottomCounts.set(chosen.bottom.id, (bottomCounts.get(chosen.bottom.id) ?? 0) + 1);
    seenComboBase.add(`${chosen.top.id}-${chosen.bottom.id}`);
    if (chosen.footwear) {
      shoeCounts.set(chosen.footwear.id, (shoeCounts.get(chosen.footwear.id) ?? 0) + 1);
    }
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
    const { top, bottom, eligibleLayers, eligibleFootwear } = base;

    // Evaluate layer compatibility and only attach when it genuinely improves/fits the look
    const compatibleLayer = pickCompatibleLayer(
      top,
      bottom,
      eligibleLayers,
      activeSeason,
      occasionFilter
    );

    if (eligibleFootwear.length === 0) {
      const unlayeredEval = evaluateOutfit({
        top,
        bottom,
        layer: undefined,
        footwear: undefined,
        undertoneScores,
        colorAffinity,
        targetOccasion: occasionFilter,
        activeSeason,
        now,
      });

      const layeredEval = compatibleLayer
        ? evaluateOutfit({
            top,
            bottom,
            layer: compatibleLayer,
            footwear: undefined,
            undertoneScores,
            colorAffinity,
            targetOccasion: occasionFilter,
            activeSeason,
            now,
          })
        : null;

      const useLayer =
        layeredEval !== null &&
        (activeSeason === 'winter'
          ? layeredEval.normalizedScore >= unlayeredEval.normalizedScore - 0.03
          : layeredEval.normalizedScore > unlayeredEval.normalizedScore);

      const evaluated = useLayer && layeredEval ? layeredEval : unlayeredEval;

      suggestions.push({
        id: `${top.id}-${bottom.id}-none`,
        top,
        bottom,
        layer: useLayer ? compatibleLayer : undefined,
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

    // Check unlayered vs compatible layered on the first pass to decide if a layer improves this pair
    const scoreShoesForLayer = (layerItem?: WardrobeItem) =>
      eligibleFootwear
        .map((shoe) => ({
          shoe,
          evaluated: evaluateOutfit({
            top,
            bottom,
            layer: layerItem,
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

    const unlayeredShoes = scoreShoesForLayer(undefined);
    const layeredShoes = compatibleLayer ? scoreShoesForLayer(compatibleLayer) : null;

    const useLayer =
      layeredShoes !== null &&
      (activeSeason === 'winter'
        ? layeredShoes[0].evaluated.normalizedScore >=
          unlayeredShoes[0].evaluated.normalizedScore - 0.03
        : layeredShoes[0].evaluated.normalizedScore >
          unlayeredShoes[0].evaluated.normalizedScore);

    const chosenLayer = useLayer ? compatibleLayer : undefined;
    const scoredShoes = useLayer && layeredShoes ? layeredShoes : unlayeredShoes;

    const best = scoredShoes[0];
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

    // Always emit the best-scoring shoe as the primary suggestion for this (top, bottom)
    suggestions.push({
      id: `${top.id}-${bottom.id}-${best.shoe.id}`,
      top,
      bottom,
      layer: chosenLayer,
      footwear: best.shoe,
      alternateFootwear: alternatesFrom(shoeOptions),
      shoeOptions,
      score: best.evaluated.score,
      normalizedScore: best.evaluated.normalizedScore,
      baseScore: best.evaluated.baseScore,
      undertoneBoostPct: best.evaluated.undertoneBoostPct,
      breakdown: best.evaluated.breakdown,
      tags: best.evaluated.tags,
      reasons: best.evaluated.reasons,
    });

    // Also include genuinely competitive runner-up shoes as candidate cards so the
    // feed showcases variety across ALL owned footwear (not just the single best shoe).
    for (let i = 1; i < scoredShoes.length; i += 1) {
      const runnerUp = scoredShoes[i];
      const gap = best.evaluated.normalizedScore - runnerUp.evaluated.normalizedScore;
      if (gap <= RUNNER_UP_SHOE_MAX_GAP && runnerUp.evaluated.normalizedScore >= RUNNER_UP_SHOE_MIN_SCORE) {
        const reorderedOptions = [
          shoeOptions[i],
          ...shoeOptions.slice(0, i),
          ...shoeOptions.slice(i + 1),
        ];
        suggestions.push({
          id: `${top.id}-${bottom.id}-${runnerUp.shoe.id}`,
          top,
          bottom,
          layer: chosenLayer,
          footwear: runnerUp.shoe,
          alternateFootwear: alternatesFrom(reorderedOptions),
          shoeOptions: reorderedOptions,
          score: runnerUp.evaluated.score,
          normalizedScore: runnerUp.evaluated.normalizedScore,
          baseScore: runnerUp.evaluated.baseScore,
          undertoneBoostPct: runnerUp.evaluated.undertoneBoostPct,
          breakdown: runnerUp.evaluated.breakdown,
          tags: runnerUp.evaluated.tags,
          reasons: runnerUp.evaluated.reasons,
        });
      }
    }
  }

  suggestions.sort((a, b) => {
    const normDiff = (b.normalizedScore ?? b.score / 100) - (a.normalizedScore ?? a.score / 100);
    if (normDiff !== 0) return normDiff;
    return b.baseScore - a.baseScore;
  });

  return diversifySuggestions(suggestions, limit);
}
