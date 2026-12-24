/**
 * Backward-compatible facade for the modular outfit pairing engine.
 *
 * New code should prefer importing from the focused single-responsibility modules:
 * - `./config`           — thresholds, weights & rule constants
 * - `./colorClassifier`  — HSL conversion, neutral classification & contrast helpers
 * - `./eligibility`      — Stage 1 minimal hard filters & candidate generation
 * - `./ruleEvaluators`   — Stage 2 normalized [0.0-1.0] rule scorers
 * - `./ranker`           — Stage 3 best-shoe picker, ranking & feed diversity pass
 * - `./capsuleAnalysis`  — separate Buy-tab 3-3-3 capsule & unlock analysis
 */

import { normalizeColor } from '../../lib/colors';
import type { OutfitSuggestion, UndertoneScores, WardrobeItem } from '../../lib/types';
import { rankOutfits } from './ranker';
import {
  COOL_BOOST_COLORS,
  WARM_BOOST_COLORS,
  evaluateColorHarmony,
} from './ruleEvaluators';

export { normalizeColor, WARM_BOOST_COLORS, COOL_BOOST_COLORS };
export { PAIRING_CONFIG } from './config';
export {
  hexToHsl,
  resolveColorHex,
  classifyColorHsl,
  classifyGarmentColor,
  hueDistance,
  lightnessSeparation,
  classifyVerticalContrast,
  isSameColorFamily,
} from './colorClassifier';
export { filterEligibleItems, buildCandidateBases } from './eligibility';
export {
  evaluateColorHarmony,
  evaluatePatternBalance,
  evaluateOccasionFormality,
  evaluateSeasonFabric,
  evaluateClassicStructure,
  evaluatePersonalizationRotation,
  evaluateOutfit,
} from './ruleEvaluators';
export { rankOutfits } from './ranker';
export { evaluateCapsuleCoverage, evaluateCandidateUnlock } from './capsuleAnalysis';

export function isWarmBoostColor(color: string): boolean {
  return WARM_BOOST_COLORS.has(normalizeColor(color));
}

export function isCoolBoostColor(color: string): boolean {
  return COOL_BOOST_COLORS.has(normalizeColor(color));
}

/**
 * Convenience pairwise color scorer using the new HSL classification & harmony rules.
 */
export function getColorPairScore(
  topColorRaw: string,
  bottomColorRaw: string,
  topHex?: string | null,
  bottomHex?: string | null
): {
  score: number;
  reason: string;
} {
  const res = evaluateColorHarmony(
    {
      id: '__top__',
      name: 'Top',
      category: 'top',
      sub_category: 'shirt',
      color: topColorRaw,
      hex_color: topHex ?? null,
      occasion: ['casual'],
      status: 'owned',
      created_at: '',
    },
    {
      id: '__bottom__',
      name: 'Bottom',
      category: 'bottom',
      sub_category: 'trousers',
      color: bottomColorRaw,
      hex_color: bottomHex ?? null,
      occasion: ['casual'],
      status: 'owned',
      created_at: '',
    }
  );
  return {
    score: Math.round(res.score * 100),
    reason: res.reason ?? 'Balanced color pairing',
  };
}

/**
 * Generates ranked, explainable, diversified outfit suggestions using the
 * upgraded 3-stage pairing pipeline.
 */
export function generateOutfitSuggestions(
  items: WardrobeItem[],
  undertoneScores: UndertoneScores,
  occasionFilter: string = 'all',
  limit: number = 12,
  options?: {
    colorAffinity?: Record<string, number>;
    activeSeason?: string | null;
    now?: Date;
  }
): OutfitSuggestion[] {
  return rankOutfits(items, undertoneScores, {
    occasionFilter,
    limit,
    colorAffinity: options?.colorAffinity,
    activeSeason: options?.activeSeason,
    now: options?.now,
  });
}
