/**
 * Module 3: Pairwise & Outfit Rule Evaluation Module (Stage 2)
 *
 * Every scorer outputs a normalized value in [0.0, 1.0] plus concise reason text
 * and structured tags so rankings remain deterministic, tunable, and explainable.
 */

import { normalizeColor, normalizeToken } from '../../lib/colors';
import type { OutfitScoreBreakdown, UndertoneScores, WardrobeItem } from '../../lib/types';
import { getUndertoneBoostInfo } from '../undertone/rollingScore';
import {
  classifyGarmentColor,
  classifyVerticalContrast,
  hueDistance,
  isSameColorFamily,
  lightnessSeparation,
  type ColorClassification,
} from './colorClassifier';
import {
  BOLD_PATTERNS,
  ELONGATING_BOTTOM_FITS,
  FORMALITY_LADDER,
  HEAVY_FABRICS,
  HIGH_OR_MID_RISES,
  LIGHT_FABRICS,
  NEUTRAL_SHOE_TOKENS,
  PAIRING_CONFIG,
  RELAXED_BOTTOM_FITS,
  SEASON_ADJACENCY,
  SHORT_OR_TUCKED_CUTS,
  SUBTLE_PATTERNS,
} from './config';

/** Warm/cool undertone palettes aligned with `CheckInModal.tsx` (see notes.md). */
export const WARM_BOOST_COLORS = new Set([
  'olive',
  'beige',
  'cream',
  'rust',
  'navy',
  'mustard',
  'maroon',
]);
export const COOL_BOOST_COLORS = new Set([
  'navy',
  'charcoal',
  'light_blue',
  'maroon',
  'white',
  'grey',
]);

export interface RuleResult {
  score: number; // 0.0 - 1.0
  reason?: string;
  tags: string[];
}

export interface OutfitEvaluationInput {
  top: WardrobeItem;
  bottom: WardrobeItem;
  layer?: WardrobeItem;
  footwear?: WardrobeItem;
  undertoneScores: UndertoneScores;
  colorAffinity?: Record<string, number>;
  targetOccasion?: string;
  activeSeason?: string | null;
  now?: Date;
}

export interface OutfitEvaluationOutput {
  normalizedScore: number; // 0.0 - 1.0
  score: number; // 0 - 100 rounded
  baseScore: number; // pre-personalization 0 - 100
  undertoneBoostPct: number;
  breakdown: OutfitScoreBreakdown;
  tags: string[];
  reasons: string[];
}

function clamp01(value: number): number {
  if (Number.isNaN(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function getAllShoeColors(footwear: WardrobeItem): ColorClassification[] {
  const tokens = [
    footwear.color,
    ...(footwear.secondary_colors ?? []),
  ].filter(Boolean);
  const seen = new Set<string>();
  const result: ColorClassification[] = [];
  for (const token of tokens) {
    const norm = normalizeColor(token);
    if (!norm || norm === 'neutral' || seen.has(norm)) continue;
    seen.add(norm);
    const hexFallback = norm === normalizeColor(footwear.color) ? footwear.hex_color : undefined;
    result.push(classifyGarmentColor(norm, hexFallback));
  }
  return result;
}

/**
 * 1. Color Harmony & Vertical Lightness Contrast
 */
export function evaluateColorHarmony(
  top: WardrobeItem,
  bottom: WardrobeItem,
  layer?: WardrobeItem,
  footwear?: WardrobeItem
): RuleResult {
  const cTop = classifyGarmentColor(top.color, top.hex_color);
  const cBottom = classifyGarmentColor(bottom.color, bottom.hex_color);
  const tags: string[] = [];
  const cfg = PAIRING_CONFIG.color;

  const deltaL = lightnessSeparation(cTop.hsl.l, cBottom.hsl.l);
  const verticalContrast = classifyVerticalContrast(cTop.hsl.l, cBottom.hsl.l);
  let harmonyScore = 0.72;
  let reason = 'Balanced color pairing';

  if (cTop.isNeutral && cBottom.isNeutral) {
    const hasLightnessSplit = deltaL >= cfg.neutralBoostDeltaL;
    harmonyScore = hasLightnessSplit ? 0.94 : 0.85;
    reason = hasLightnessSplit
      ? `Crisp ${cTop.token.replace(/_/g, ' ')} & ${cBottom.token.replace(/_/g, ' ')} neutral contrast`
      : `Safe ${cTop.token.replace(/_/g, ' ')} & ${cBottom.token.replace(/_/g, ' ')} neutral pairing`;
    if (hasLightnessSplit) tags.push('neutral-contrast');
  } else if (cTop.isNeutral || cBottom.isNeutral) {
    harmonyScore = verticalContrast === 'sharp' ? 0.92 : verticalContrast === 'balanced' ? 0.88 : 0.82;
    reason = 'Balanced neutral anchor combination';
    tags.push('neutral-anchor');
  } else {
    const deltaH = hueDistance(cTop.hsl.h, cBottom.hsl.h);
    if (deltaH <= cfg.monochromeMaxDeltaH) {
      if (deltaL >= cfg.monochromeMinDeltaL) {
        harmonyScore = 0.94;
        reason = 'Sharp monochromatic look with lightness contrast';
        tags.push('monochrome-contrast');
      } else {
        harmonyScore = 0.42;
        reason = 'Flat monochrome — add lightness separation';
        tags.push('flat-monochrome');
      }
    } else if (deltaH >= cfg.analogousMinDeltaH && deltaH <= cfg.analogousMaxDeltaH) {
      harmonyScore = 0.88;
      reason = 'Smooth analogous color harmony';
      tags.push('analogous-harmony');
    } else if (deltaH >= cfg.complementaryMinDeltaH && deltaH <= cfg.complementaryMaxDeltaH) {
      const bothSaturated =
        cTop.hsl.s >= cfg.highSaturationThreshold && cBottom.hsl.s >= cfg.highSaturationThreshold;
      harmonyScore = bothSaturated ? 0.72 : 0.91;
      reason = bothSaturated
        ? 'High-contrast complementary colors (bold blocks)'
        : 'Refined muted complementary contrast';
      tags.push('complementary');
    } else {
      harmonyScore = 0.65;
      reason = 'Experimental hue pairing';
    }
  }

  // Vertical lightness contrast refinement
  if (verticalContrast === 'sharp') {
    harmonyScore += 0.04;
    tags.push('sharp-contrast');
  } else if (verticalContrast === 'flat' && !tags.includes('flat-monochrome') && !cTop.isNeutral) {
    harmonyScore -= 0.08;
  }

  // Mild layer/footwear color compatibility refinement
  if (layer) {
    const cLayer = classifyGarmentColor(layer.color, layer.hex_color);
    if (cLayer.isNeutral) {
      harmonyScore += 0.02;
    } else if (hueDistance(cLayer.hsl.h, cTop.hsl.h) > 60 && hueDistance(cLayer.hsl.h, cTop.hsl.h) < 150) {
      harmonyScore -= 0.05;
    }
  }

  if (footwear) {
    const shoeColors = getAllShoeColors(footwear);
    const matchesNeutral = shoeColors.some((sc) => sc.isNeutral || NEUTRAL_SHOE_TOKENS.has(sc.token));
    if (matchesNeutral) {
      harmonyScore += 0.02;
    }
  }

  return {
    score: clamp01(harmonyScore),
    reason,
    tags,
  };
}

/**
 * 2. Pattern Balance ("Rule of One")
 */
export function evaluatePatternBalance(items: WardrobeItem[]): RuleResult {
  let boldCount = 0;
  let subtleCount = 0;

  for (const item of items) {
    const pat = normalizeToken(item.pattern);
    if (!pat || pat === 'solid') continue;
    if (BOLD_PATTERNS.has(pat)) {
      boldCount += 1;
    } else if (SUBTLE_PATTERNS.has(pat)) {
      subtleCount += 1;
    } else {
      // Unknown non-solid pattern defaults to bold to stay conservative
      boldCount += 1;
    }
  }

  const cfg = PAIRING_CONFIG.pattern;

  if (boldCount === 0 && subtleCount === 0) {
    return { score: cfg.solidPlusSolid, tags: ['clean-solids'] };
  }
  if ((boldCount === 1 && subtleCount === 0) || (boldCount === 0 && subtleCount === 1)) {
    return {
      score: cfg.onePatternPlusSolids,
      reason: 'Rule of One pattern balance',
      tags: ['rule-of-one'],
    };
  }
  if (boldCount === 1 && subtleCount >= 1) {
    return {
      score: cfg.oneBoldOneSubtle,
      reason: 'One bold pattern softened by subtle texture',
      tags: ['balanced-texture'],
    };
  }
  if (boldCount === 0 && subtleCount >= 2) {
    return {
      score: 0.82,
      tags: ['layered-textures'],
    };
  }
  return {
    score: cfg.competingBoldPatterns,
    reason: 'Competing bold patterns — try swapping to a solid',
    tags: ['pattern-clash'],
  };
}

function getFormalityLevels(item: WardrobeItem): { levels: number[]; isEthnic: boolean } {
  const occasions = (item.occasion ?? []).map(normalizeToken);
  const levels: number[] = [];
  let isEthnic = false;
  for (const occ of occasions) {
    if (occ === 'ethnic') {
      isEthnic = true;
    } else if (occ in FORMALITY_LADDER) {
      levels.push(FORMALITY_LADDER[occ]);
    }
  }
  // Fail-open default to casual when occasion metadata is missing
  if (levels.length === 0 && !isEthnic) {
    levels.push(FORMALITY_LADDER.casual);
  }
  return { levels, isEthnic };
}

function pairFormalityScore(a: WardrobeItem, b: WardrobeItem): { score: number; bridged: boolean } {
  const fa = getFormalityLevels(a);
  const fb = getFormalityLevels(b);
  const cfg = PAIRING_CONFIG.formality;

  // Ethnic track
  if (fa.isEthnic && fb.isEthnic) return { score: cfg.exactMatch, bridged: false };
  if (fa.isEthnic || fb.isEthnic) {
    const otherLevels = fa.isEthnic ? fb.levels : fa.levels;
    if (otherLevels.includes(FORMALITY_LADDER.sporty)) {
      return { score: cfg.extremeJump, bridged: false };
    }
    return { score: cfg.ethnicWithNeutral, bridged: false };
  }

  // Minimum ordinal gap across each item's supported occasions
  let minGap = Infinity;
  let bridged = false;
  for (const la of fa.levels) {
    for (const lb of fb.levels) {
      const gap = Math.abs(la - lb);
      if (gap < minGap) {
        minGap = gap;
        bridged = gap === 1 && (la === FORMALITY_LADDER.smart_casual || lb === FORMALITY_LADDER.smart_casual);
      }
    }
  }

  if (minGap === 0) return { score: cfg.exactMatch, bridged: false };
  if (minGap === 1) return { score: cfg.adjacentStep, bridged };
  if (minGap === 2) return { score: cfg.twoStepsApart, bridged: false };
  return { score: cfg.extremeJump, bridged: false };
}

/**
 * 3. Occasion & Formality Consistency
 */
export function evaluateOccasionFormality(
  items: WardrobeItem[],
  targetOccasion?: string
): RuleResult {
  const tags: string[] = [];
  let worstScore = 1.0;
  let anyBridged = false;

  for (let i = 0; i < items.length; i += 1) {
    for (let j = i + 1; j < items.length; j += 1) {
      const res = pairFormalityScore(items[i], items[j]);
      if (res.score < worstScore) worstScore = res.score;
      if (res.bridged) anyBridged = true;
    }
  }

  let score = worstScore;

  // Softly rank items matching the user's selected occasion tab higher without hard-filtering
  if (targetOccasion && targetOccasion !== 'all') {
    const target = normalizeToken(targetOccasion);
    const matchingCount = items.filter((item) =>
      (item.occasion ?? []).map(normalizeToken).includes(target)
    ).length;
    const matchRatio = items.length > 0 ? matchingCount / items.length : 1;
    score = score * (0.45 + 0.55 * matchRatio);
    if (matchRatio === 1) tags.push('occasion-match');
  }

  if (anyBridged && score >= 0.7) {
    tags.push('smart-casual-bridge');
  }

  return {
    score: clamp01(score),
    reason:
      score <= 0.25
        ? 'Wide formality jump between pieces'
        : anyBridged && score >= 0.7
          ? 'Smart-casual bridge pairing'
          : undefined,
    tags,
  };
}

/**
 * 4. Season & Fabric Weight Balance
 */
export function evaluateSeasonFabric(
  items: WardrobeItem[],
  activeSeason?: string | null
): RuleResult {
  const cfg = PAIRING_CONFIG.season;
  // Footwear material (e.g. leather/suede shoes) isn't a layering-weight signal like a
  // linen top or a wool coat — exclude it from the light/heavy fabric mismatch check.
  const normalizedFabrics = items
    .filter((i) => i.category !== 'footwear')
    .map((i) => normalizeToken(i.fabric));
  const hasLight = normalizedFabrics.some((f) => LIGHT_FABRICS.has(f));
  const hasHeavy = normalizedFabrics.some((f) => HEAVY_FABRICS.has(f));

  if (hasLight && hasHeavy) {
    return {
      score: cfg.oppositeFabricWeight,
      reason: 'Contrasting fabric weights (light + heavy)',
      tags: ['fabric-weight-mismatch'],
    };
  }

  const itemSeasons = items.map((i) => {
    const list = (i.season ?? []).map(normalizeToken).filter(Boolean);
    return list.length === 0 ? ['all_season'] : list;
  });

  // Check pairwise compatibility
  let worstScore: number = cfg.exactOrAllSeason;
  for (let i = 0; i < itemSeasons.length; i += 1) {
    for (let j = i + 1; j < itemSeasons.length; j += 1) {
      const a = itemSeasons[i];
      const b = itemSeasons[j];
      if (a.includes('all_season') || b.includes('all_season')) continue;
      if (a.some((s) => b.includes(s))) continue;
      const isAdjacent = a.some((sa) => (SEASON_ADJACENCY[sa] ?? []).some((adj) => b.includes(adj)));
      const pairScore = isAdjacent ? cfg.adjacentTransitional : cfg.mismatch;
      if (pairScore < worstScore) worstScore = pairScore;
    }
  }

  if (activeSeason && activeSeason !== 'all_season') {
    const target = normalizeToken(activeSeason);
    const allMatch = itemSeasons.every((list) => list.includes('all_season') || list.includes(target));
    if (!allMatch) {
      worstScore = Math.min(worstScore, cfg.adjacentTransitional);
    }
  }

  return {
    score: clamp01(worstScore),
    tags: worstScore >= 0.95 ? ['season-aligned'] : [],
  };
}

/**
 * 5. Classic Styling Rules (Deduplicated inside one 0.15 bucket):
 *    - Sandwich Method (Bookend Rule)
 *    - 3-Color / 60-30-10 Rule
 *    - Rule of Thirds (Proportion — metadata-driven)
 */
export function evaluateClassicStructure(
  top: WardrobeItem,
  bottom: WardrobeItem,
  layer?: WardrobeItem,
  footwear?: WardrobeItem
): RuleResult {
  const tags: string[] = [];
  const reasons: string[] = [];
  const cfg = PAIRING_CONFIG.classic;

  const cTop = classifyGarmentColor(top.color, top.hex_color);
  const cBottom = classifyGarmentColor(bottom.color, bottom.hex_color);
  const cLayer = layer ? classifyGarmentColor(layer.color, layer.hex_color) : undefined;
  const shoeColors = footwear ? getAllShoeColors(footwear) : [];

  // (a) Sandwich / Bookend Rule
  let sandwichScore = 0.55;
  if (footwear && shoeColors.length > 0) {
    const echoesTopOrLayer = shoeColors.some(
      (sc) => isSameColorFamily(sc, cTop) || (cLayer ? isSameColorFamily(sc, cLayer) : false)
    );
    const contrastsBottom = !shoeColors.some((sc) => isSameColorFamily(sc, cBottom));
    const accentEcho =
      shoeColors.slice(1).some((sc) => isSameColorFamily(sc, cTop) || isSameColorFamily(sc, cBottom));

    if (echoesTopOrLayer && contrastsBottom) {
      sandwichScore = 1.0;
      tags.push('bookend');
      reasons.push('Sandwich rule: shoes echo top/layer');
    } else if (accentEcho) {
      sandwichScore = 0.92;
      tags.push('shoe-accent-echo');
      const matched = shoeColors.slice(1).find((sc) => isSameColorFamily(sc, cTop) || isSameColorFamily(sc, cBottom));
      if (matched) {
        reasons.push(`Shoe accents echo ${matched.token.replace(/_/g, ' ')}`);
      }
    } else if (shoeColors.some((sc) => sc.isNeutral || NEUTRAL_SHOE_TOKENS.has(sc.token))) {
      sandwichScore = 0.78;
    } else if (echoesTopOrLayer) {
      sandwichScore = 0.85;
      tags.push('bookend');
    }
  }

  // (b) 3-Color / 60-30-10 Rule (free anchors don't count toward cap)
  const outfitColors = [cTop, cBottom, ...(cLayer ? [cLayer] : []), ...shoeColors];
  const chromaticBuckets = new Set<number>();
  for (const col of outfitColors) {
    if (col.isFreeAnchor || col.isNeutral || col.hueBucket === null) continue;
    chromaticBuckets.add(col.hueBucket);
  }
  const chromaticCount = chromaticBuckets.size;
  let colorCountScore = 1.0;
  if (chromaticCount <= 2) {
    colorCountScore = 1.0;
    tags.push('60-30-10');
  } else if (chromaticCount === cfg.maxChromaticHues) {
    colorCountScore = 0.88;
  } else {
    colorCountScore = 0.28;
    reasons.push('4+ distinct hues — simplify to 3 colors');
    tags.push('too-many-hues');
  }

  // (c) Rule of Thirds (Proportion — metadata-driven, no hardcoded height math)
  const topFit = normalizeToken(top.fit);
  const topSub = normalizeToken(top.sub_category);
  const bottomRise = normalizeToken(bottom.rise);
  const bottomFit = normalizeToken(bottom.fit);

  const isShorterTop =
    SHORT_OR_TUCKED_CUTS.has(topFit) ||
    topSub.includes('crop') ||
    (top.notes ? /tuck|crop/i.test(top.notes) : false);
  const isGoodRise = HIGH_OR_MID_RISES.has(bottomRise);
  const isElongatingBottom = ELONGATING_BOTTOM_FITS.has(bottomFit);
  const isRelaxedBottom = RELAXED_BOTTOM_FITS.has(bottomFit);

  let thirdsScore = 0.72; // neutral baseline when untucked / metadata sparse
  if (isShorterTop && isGoodRise && isElongatingBottom) {
    thirdsScore = 1.0;
    tags.push('rule-of-thirds');
    reasons.push('1:2 silhouette balance');
  } else if (isGoodRise && isElongatingBottom) {
    thirdsScore = 0.90;
    tags.push('elongating-fit');
  } else if (isShorterTop && isGoodRise) {
    thirdsScore = 0.88;
    tags.push('rule-of-thirds');
  } else if (isRelaxedBottom && !isShorterTop) {
    thirdsScore = 0.65; // mild preference, no harsh penalty
  }

  const combined =
    sandwichScore * cfg.sandwichWeight +
    colorCountScore * cfg.colorCountWeight +
    thirdsScore * cfg.ruleOfThirdsWeight;

  return {
    score: clamp01(combined),
    reason: reasons[0],
    tags,
  };
}

/**
 * 6. Bounded Personalization & Wear Rotation (strictly inside [0.0, 1.0])
 */
export function evaluatePersonalizationRotation(
  items: WardrobeItem[],
  undertoneScores: UndertoneScores,
  colorAffinity: Record<string, number> = {},
  now: Date = new Date()
): { score: number; undertoneBoostPct: number; reason?: string; tags: string[] } {
  const cfg = PAIRING_CONFIG.rotation;
  const boostInfo = getUndertoneBoostInfo(undertoneScores);
  const tags: string[] = [];
  let score = cfg.baseScore;
  let undertoneBoostPct = 0;
  let reason: string | undefined;

  // Undertone match (strictly bounded inside the 0.15 bucket)
  const itemColors = items.map((i) => normalizeColor(i.color));
  if (boostInfo.dominant === 'warm' && boostInfo.boostPercent > 0) {
    if (itemColors.some((c) => WARM_BOOST_COLORS.has(c))) {
      undertoneBoostPct = boostInfo.boostPercent;
      score += boostInfo.boostPercent >= 15 ? cfg.strongUndertoneBonus : cfg.moderateUndertoneBonus;
      tags.push('undertone-match');
      reason = `Warm undertone boost (+${undertoneBoostPct}%)`;
    }
  } else if (boostInfo.dominant === 'cool' && boostInfo.boostPercent > 0) {
    if (itemColors.some((c) => COOL_BOOST_COLORS.has(c))) {
      undertoneBoostPct = boostInfo.boostPercent;
      score += boostInfo.boostPercent >= 15 ? cfg.strongUndertoneBonus : cfg.moderateUndertoneBonus;
      tags.push('undertone-match');
      reason = `Cool undertone boost (+${undertoneBoostPct}%)`;
    }
  }

  // Rolling color affinity nudge (subtle, capped so it never causes echo chambers).
  // Range stops at 3 so it never overlaps with the Buy tab's `>= 4` echo-chamber warning
  // in fitRules.ts — the two modules must not send contradictory signals on the same hit count.
  const hasAffinityHit = itemColors.some((c) => (colorAffinity[c] ?? 0) >= 2 && (colorAffinity[c] ?? 0) <= 3);
  if (hasAffinityHit) {
    score += 0.04;
  }

  // Wear rotation freshness based on `last_worn_at`
  const nowMs = now.getTime();
  const daysSinceList = items
    .map((i) => (i.last_worn_at ? (nowMs - new Date(i.last_worn_at).getTime()) / (1000 * 60 * 60 * 24) : null))
    .filter((d): d is number => d !== null && !Number.isNaN(d) && d >= 0);

  if (daysSinceList.length > 0) {
    const mostRecent = Math.min(...daysSinceList);
    if (mostRecent < cfg.recentPenaltyMaxDays) {
      const decay = 1 - mostRecent / cfg.recentPenaltyMaxDays;
      score -= cfg.recentPenaltyMax * decay;
      tags.push('recently-worn');
    } else if (mostRecent >= cfg.freshnessStartDays) {
      const span = Math.max(1, cfg.freshnessFullDays - cfg.freshnessStartDays);
      const freshnessRatio = Math.min(1, (mostRecent - cfg.freshnessStartDays) / span);
      score += cfg.freshnessBonusMax * freshnessRatio;
      tags.push('fresh-rotation');
      if (!reason) reason = 'Fresh in rotation';
    }
  }

  return {
    score: clamp01(score),
    undertoneBoostPct,
    reason,
    tags,
  };
}

/**
 * Full Stage-2 evaluation of a complete outfit tuple.
 */
export function evaluateOutfit(input: OutfitEvaluationInput): OutfitEvaluationOutput {
  const { top, bottom, layer, footwear, undertoneScores, colorAffinity, targetOccasion, activeSeason, now } = input;
  const presentItems = [top, bottom, ...(layer ? [layer] : []), ...(footwear ? [footwear] : [])];

  const colorRes = evaluateColorHarmony(top, bottom, layer, footwear);
  const patternRes = evaluatePatternBalance(presentItems);
  const formalityRes = evaluateOccasionFormality(presentItems, targetOccasion);
  const seasonRes = evaluateSeasonFabric(presentItems, activeSeason);
  const classicRes = evaluateClassicStructure(top, bottom, layer, footwear);
  const rotationRes = evaluatePersonalizationRotation(presentItems, undertoneScores, colorAffinity, now);

  const w = PAIRING_CONFIG.weights;
  const breakdown: OutfitScoreBreakdown = {
    occasionFormality: Math.round(formalityRes.score * 1000) / 1000,
    seasonFabric: Math.round(seasonRes.score * 1000) / 1000,
    colorHarmony: Math.round(colorRes.score * 1000) / 1000,
    patternBalance: Math.round(patternRes.score * 1000) / 1000,
    classicStructure: Math.round(classicRes.score * 1000) / 1000,
    personalizationRotation: Math.round(rotationRes.score * 1000) / 1000,
  };

  const prePersonalizationWeight = 1 - w.personalizationRotation;
  const baseNormalized =
    (formalityRes.score * w.occasionFormality +
      seasonRes.score * w.seasonFabric +
      colorRes.score * w.colorHarmony +
      patternRes.score * w.patternBalance +
      classicRes.score * w.classicStructure) /
    prePersonalizationWeight;

  const normalizedScore = clamp01(
    formalityRes.score * w.occasionFormality +
      seasonRes.score * w.seasonFabric +
      colorRes.score * w.colorHarmony +
      patternRes.score * w.patternBalance +
      classicRes.score * w.classicStructure +
      rotationRes.score * w.personalizationRotation
  );

  const tags = Array.from(
    new Set([
      ...colorRes.tags,
      ...patternRes.tags,
      ...formalityRes.tags,
      ...seasonRes.tags,
      ...classicRes.tags,
      ...rotationRes.tags,
    ])
  );

  const reasons = [
    colorRes.reason,
    classicRes.reason,
    patternRes.reason,
    formalityRes.reason,
    seasonRes.reason,
    rotationRes.reason,
  ].filter((r): r is string => Boolean(r));

  return {
    normalizedScore: Math.round(normalizedScore * 1000) / 1000,
    score: Math.round(normalizedScore * 100),
    baseScore: Math.round(baseNormalized * 100),
    undertoneBoostPct: rotationRes.undertoneBoostPct,
    breakdown,
    tags,
    reasons,
  };
}
