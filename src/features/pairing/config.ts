/**
 * Centralized configuration & tunable thresholds for the modular pairing engine
 * and the separate 3-3-3 Capsule Analysis module.
 *
 * All weights in `SCORE_WEIGHTS` sum to 1.00 so no single rule or overlapping
 * bonus can distort outfit rankings.
 */

export const PAIRING_CONFIG = {
  /** Normalized Stage-2 scoring weights (must sum to 1.00). */
  weights: {
    occasionFormality: 0.20,
    seasonFabric: 0.10,
    colorHarmony: 0.25,
    patternBalance: 0.15,
    classicStructure: 0.15,
    personalizationRotation: 0.15,
  },

  /** Color classification thresholds applied BEFORE hue harmony checks. */
  color: {
    /** S <= 15% => achromatic neutral (white, off-white, grey, charcoal, black). */
    achromaticMaxSaturation: 15,
    /** S <= 40% AND (L <= 32% OR L >= 70%) => chromatic neutral (navy, olive, beige, brown...). */
    chromaticNeutralMaxSaturation: 40,
    chromaticNeutralDarkMaxLightness: 32,
    chromaticNeutralLightMinLightness: 70,

    /** Circular hue distance ranges (0-180 degrees). */
    monochromeMaxDeltaH: 15,
    analogousMinDeltaH: 30,
    analogousMaxDeltaH: 60,
    complementaryMinDeltaH: 150,
    complementaryMaxDeltaH: 180,

    /** Lightness separation (|L1 - L2|, 0-100 scale). */
    monochromeMinDeltaL: 20,
    neutralBoostDeltaL: 20,
    verticalSharpDeltaL: 35,
    verticalBalancedMinDeltaL: 15,

    /** Saturation threshold for treating a chromatic block as "highly saturated". */
    highSaturationThreshold: 60,
  },

  /** Pattern balance ("Rule of One") normalized scores. */
  pattern: {
    solidPlusSolid: 0.90,
    onePatternPlusSolids: 1.00,
    oneBoldOneSubtle: 0.75,
    competingBoldPatterns: 0.18,
  },

  /** Occasion & formality ordinal ladder. */
  formality: {
    exactMatch: 1.00,
    adjacentStep: 0.82,
    twoStepsApart: 0.45,
    extremeJump: 0.10,
    ethnicWithNeutral: 0.65,
  },

  /** Season & fabric weight balance. */
  season: {
    exactOrAllSeason: 1.00,
    adjacentTransitional: 0.75,
    mismatch: 0.35,
    oppositeFabricWeight: 0.20,
  },

  /** Deduplicated Classic Structure bucket (internal weights sum to 1.00). */
  classic: {
    sandwichWeight: 0.35,
    colorCountWeight: 0.35,
    ruleOfThirdsWeight: 0.30,
    maxChromaticHues: 3,
  },

  /** Bounded personalization & wear-rotation nudges inside the 0.15 bucket. */
  rotation: {
    baseScore: 0.55,
    moderateUndertoneBonus: 0.12, // corresponds to +5% check-in tier
    strongUndertoneBonus: 0.28, // corresponds to +15% check-in tier
    recentPenaltyMaxDays: 3,
    recentPenaltyMax: 0.20,
    freshnessStartDays: 7,
    freshnessFullDays: 14,
    freshnessBonusMax: 0.17,
  },

  /** Best-layer selection weights/cutoffs used by `pickCompatibleLayer` in ranker.ts. */
  layerPick: {
    formalityWeight: 0.4,
    seasonWeight: 0.35,
    patternWeight: 0.25,
    minFormality: 0.7,
    minSeason: 0.75,
    minPattern: 0.7,
  },

  /** Feed diversity constraints for Stage 3 ranking. */
  diversity: {
    maxSameTopInRow: 1,
    maxSameBottomInRow: 1,
    maxOccurrencesPerTop: 3,
    maxOccurrencesPerBottom: 3,
  },

  /** Separate Buy-tab 3-3-3 Capsule Analysis settings. */
  capsule: {
    targetTops: 3,
    targetBottoms: 3,
    targetShoes: 3,
    targetOutfits: 27, // 3 x 3 x 3
    minOutfitScore: 0.68, // normalized 0-1 threshold for counting as viable
    minOpposingMatches: 2,
    defaultMonthlyBudget: 1700,
  },
} as const;

export const FORMALITY_LADDER: Record<string, number> = {
  sporty: 0,
  casual: 1,
  smart_casual: 2,
  business_casual: 3,
  formal: 4,
};

export const SEASON_ADJACENCY: Record<string, string[]> = {
  summer: ['monsoon', 'spring', 'autumn'],
  monsoon: ['summer', 'autumn', 'spring'],
  winter: ['autumn', 'spring'],
  spring: ['summer', 'monsoon', 'autumn', 'winter'],
  autumn: ['winter', 'monsoon', 'summer', 'spring'],
};

export const LIGHT_FABRICS = new Set([
  'linen',
  'cotton_poplin',
  'voile',
  'seersucker',
  'chambray',
  'mesh',
  'silk',
]);

export const HEAVY_FABRICS = new Set([
  'wool',
  'fleece',
  'flannel',
  'corduroy',
  'tweed',
  'leather',
  'suede',
  'down',
  'puffer',
  'velvet',
  'heavy_knit',
]);

export const FREE_ANCHOR_TOKENS = new Set([
  'white',
  'black',
  'grey',
  'charcoal',
  'indigo',
]);

export const NEUTRAL_SHOE_TOKENS = new Set([
  'white',
  'black',
  'brown',
  'tan',
  'grey',
  'cream',
  'beige',
  'charcoal',
]);

export const SUBTLE_PATTERNS = new Set([
  'textured',
  'micro_pattern',
  'herringbone',
  'pique',
  'waffle',
  'melange',
  'heathered',
  'ribbed',
  'oxford',
  'twill',
]);

export const BOLD_PATTERNS = new Set([
  'striped',
  'checked',
  'plaid',
  'printed',
  'floral',
  'graphic',
  'paisley',
  'polka_dot',
  'camo',
  'colorblock',
]);

export const SHORT_OR_TUCKED_CUTS = new Set([
  'crop',
  'cropped',
  'tucked',
  'fitted',
  'boxy',
  'waist_length',
]);

export const HIGH_OR_MID_RISES = new Set([
  'mid_rise',
  'high_rise',
  'mid',
  'high',
]);

export const ELONGATING_BOTTOM_FITS = new Set([
  'slim_tapered',
  'slim',
  'straight',
  'tapered',
  'ankle_length',
]);

export const RELAXED_BOTTOM_FITS = new Set([
  'relaxed',
  'regular',
  'loose',
  'baggy',
]);
