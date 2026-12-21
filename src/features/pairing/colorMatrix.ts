import { getUndertoneBoostInfo } from '../undertone/rollingScore';
import type { OutfitSuggestion, UndertoneScores, WardrobeItem } from '../../lib/types';

export const WARM_BOOST_COLORS = new Set(['olive', 'beige', 'cream', 'maroon', 'navy']);
export const COOL_BOOST_COLORS = new Set(['charcoal', 'light_blue', 'white', 'grey']);
const NEUTRAL_COLORS = new Set(['white', 'cream', 'beige', 'grey', 'charcoal', 'black', 'navy', 'khaki', 'brown', 'tan', 'indigo']);

const COLOR_SYNONYMS: Record<string, string> = {
  'off-white': 'cream',
  'off white': 'cream',
  ivory: 'cream',
  'sky blue': 'light_blue',
  sky: 'light_blue',
  gray: 'grey',
  burgundy: 'maroon',
  wine: 'maroon',
  'dark blue': 'navy',
  'dark jeans': 'indigo',
  denim: 'indigo',
  stone: 'beige',
  sand: 'beige',
  slate: 'charcoal',
};

export function normalizeColor(raw?: string | null): string {
  if (!raw) return 'neutral';
  const cleaned = raw.toLowerCase().trim().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  return COLOR_SYNONYMS[cleaned] ?? cleaned.replace(/\s+/g, '_');
}

export function isWarmBoostColor(color: string): boolean {
  return WARM_BOOST_COLORS.has(normalizeColor(color));
}

export function isCoolBoostColor(color: string): boolean {
  return COOL_BOOST_COLORS.has(normalizeColor(color));
}

export function getColorPairScore(topColorRaw: string, bottomColorRaw: string): {
  score: number;
  reason: string;
} {
  const top = normalizeColor(topColorRaw);
  const bottom = normalizeColor(bottomColorRaw);

  if (top === bottom) {
    if (NEUTRAL_COLORS.has(top)) {
      return { score: 66, reason: `Monochrome ${top.replace('_', ' ')} pairing` };
    }
    return { score: 42, reason: 'Same bright hue — add contrast if possible' };
  }

  const pairKey = [top, bottom].sort().join('+');
  const classicPairs: Record<string, { score: number; reason: string }> = {
    'navy+white': { score: 96, reason: 'Classic high-contrast white & navy' },
    'charcoal+white': { score: 95, reason: 'Sharp white & charcoal contrast' },
    'indigo+white': { score: 94, reason: 'Crisp white & dark denim staple' },
    'beige+white': { score: 90, reason: 'Clean tonal white & beige' },
    'olive+white': { score: 93, reason: 'Balanced white & olive pairing' },
    'black+white': { score: 92, reason: 'Timeless monochrome contrast' },
    'cream+navy': { score: 94, reason: 'Refined cream & navy harmony' },
    'cream+olive': { score: 93, reason: 'Warm earthy cream & olive' },
    'light_blue+navy': { score: 92, reason: 'Tonal light blue & navy' },
    'charcoal+light_blue': { score: 92, reason: 'Crisp light blue & charcoal' },
    'beige+light_blue': { score: 91, reason: 'Fresh light blue & beige' },
    'beige+navy': { score: 93, reason: 'Smart navy & beige pairing' },
    'beige+maroon': { score: 91, reason: 'Rich maroon & neutral beige' },
    'grey+maroon': { score: 89, reason: 'Balanced maroon & grey' },
    'charcoal+maroon': { score: 90, reason: 'Deep maroon & charcoal' },
    'beige+olive': { score: 89, reason: 'Earthy olive & beige tonal mix' },
    'grey+navy': { score: 90, reason: 'Reliable navy & grey combo' },
    'khaki+navy': { score: 91, reason: 'Classic navy & khaki' },
    'indigo+light_blue': { score: 86, reason: 'Layered tonal blues' },
  };

  if (classicPairs[pairKey]) return classicPairs[pairKey];

  if (NEUTRAL_COLORS.has(top) || NEUTRAL_COLORS.has(bottom)) {
    return { score: 82, reason: 'Safe neutral anchor combination' };
  }

  return { score: 62, reason: 'Experimental color pairing' };
}

function getFootwearBonus(
  footwear: WardrobeItem | undefined,
  topColor: string,
  bottomColor: string
): { bonus: number; reason?: string } {
  if (!footwear) return { bonus: 0 };
  const allShoeColors = [
    normalizeColor(footwear.color),
    ...(footwear.secondary_colors ?? []).map((c) => normalizeColor(c)),
  ];
  const uniqueColors = Array.from(new Set(allShoeColors.filter((c) => c && c !== 'neutral')));
  const topNorm = normalizeColor(topColor);
  const bottomNorm = normalizeColor(bottomColor);

  const hasNeutralAnchor = uniqueColors.some(
    (c) => c === 'white' || c === 'black' || c === 'brown' || c === 'tan' || c === 'grey' || c === 'cream'
  );
  const accentMatch = uniqueColors.find((c) => c === topNorm || c === bottomNorm);

  if (hasNeutralAnchor && accentMatch && accentMatch !== normalizeColor(footwear.color)) {
    return {
      bonus: 8,
      reason: `Shoe accents echo ${accentMatch.replace(/_/g, ' ')}`,
    };
  }
  if (hasNeutralAnchor) {
    return { bonus: 6 };
  }
  if (accentMatch) {
    return {
      bonus: 5,
      reason: `Shoe matches ${accentMatch.replace(/_/g, ' ')}`,
    };
  }
  return { bonus: 2 };
}

export function generateOutfitSuggestions(
  items: WardrobeItem[],
  undertoneScores: UndertoneScores,
  occasionFilter: string = 'all',
  limit: number = 12
): OutfitSuggestion[] {
  // STRICT RULE: only use owned items for outfit pairing
  const owned = items.filter((item) => item.status === 'owned');
  const matchesOccasion = (item: WardrobeItem) =>
    occasionFilter === 'all' ||
    item.occasion.some((o) => o.toLowerCase() === occasionFilter.toLowerCase());

  const tops = owned.filter((i) => i.category === 'top' && matchesOccasion(i));
  const bottoms = owned.filter((i) => i.category === 'bottom' && matchesOccasion(i));
  const footwears = owned.filter((i) => i.category === 'footwear' && matchesOccasion(i));
  const layers = owned.filter((i) => i.category === 'layer' && matchesOccasion(i));

  const fallbackFootwear = footwears.length > 0 ? footwears : owned.filter((i) => i.category === 'footwear');

  const boostInfo = getUndertoneBoostInfo(undertoneScores);
  const suggestions: OutfitSuggestion[] = [];

  for (const top of tops) {
    for (const bottom of bottoms) {
      const pair = getColorPairScore(top.color, bottom.color);
      const reasons: string[] = [pair.reason];

      const footwear = fallbackFootwear[0];
      const fw = getFootwearBonus(footwear, top.color, bottom.color);
      if (fw.reason) reasons.push(fw.reason);
      const baseRaw = Math.min(100, pair.score + fw.bonus);

      let appliedBoostPct = 0;
      const topNorm = normalizeColor(top.color);
      const bottomNorm = normalizeColor(bottom.color);

      if (boostInfo.dominant === 'warm' && boostInfo.boostPercent > 0) {
        if (WARM_BOOST_COLORS.has(topNorm) || WARM_BOOST_COLORS.has(bottomNorm)) {
          appliedBoostPct = boostInfo.boostPercent;
          reasons.push(`Warm undertone boost (+${appliedBoostPct}%)`);
        }
      } else if (boostInfo.dominant === 'cool' && boostInfo.boostPercent > 0) {
        if (COOL_BOOST_COLORS.has(topNorm) || COOL_BOOST_COLORS.has(bottomNorm)) {
          appliedBoostPct = boostInfo.boostPercent;
          reasons.push(`Cool undertone boost (+${appliedBoostPct}%)`);
        }
      }

      const boostedScore = Math.min(
        100,
        Math.round(baseRaw * (1 + appliedBoostPct / 100))
      );

      // Pick a neutral compatible layer if available
      const layer = layers.find((l) => {
        const lc = normalizeColor(l.color);
        return lc !== topNorm && NEUTRAL_COLORS.has(lc);
      });

      suggestions.push({
        id: `${top.id}-${bottom.id}-${footwear?.id ?? 'none'}`,
        top,
        bottom,
        layer,
        footwear,
        score: boostedScore,
        baseScore: baseRaw,
        undertoneBoostPct: appliedBoostPct,
        reasons,
      });
    }
  }

  suggestions.sort((a, b) => b.score - a.score);
  return suggestions.slice(0, limit);
}
