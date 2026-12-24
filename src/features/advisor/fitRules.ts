import { WARM_BOOST_COLORS, COOL_BOOST_COLORS } from '../pairing/colorMatrix';
import { normalizeColor, normalizeToken } from '../../lib/colors';
import { getUndertoneBoostInfo } from '../undertone/rollingScore';
import type { FitEvaluation, GapReportItem, UserProfile } from '../../lib/types';

export const HARD_AVOID_FITS = ['baggy', 'oversized', 'pleated', 'low_rise', 'longline'];
export const POSITIVE_FIT_TOKENS = [
  'slim_tapered',
  'straight',
  'slim',
  'mid_rise',
  'crop',
  'ankle_length',
];
export const HEM_BADGE_TEXT = 'Hem to ~26.5" (keep original hem)';

const HEM_ELIGIBLE_SUBCATEGORIES = new Set(['jeans', 'chinos', 'formal_trousers', 'trousers']);

export interface CandidateProduct {
  name?: string;
  category: 'top' | 'bottom' | 'footwear' | 'layer';
  sub_category?: string;
  color?: string | null;
  fit?: string | null;
  rise?: string | null;
  inseam_in?: number | null;
  is_hemmed?: boolean;
  price?: number | null;
}

/**
 * Deterministic duplicate check against owned items using normalized sub_category + color.
 */
export function findDuplicateOwnedItem<
  T extends { name: string; sub_category: string; color: string; status: string }
>(
  candidate: { sub_category?: string | null; color?: string | null },
  existingItems: T[]
): T | null {
  const targetSub = normalizeToken(candidate.sub_category);
  const targetColor = normalizeColor(candidate.color);
  if (!targetSub || !targetColor || targetColor === 'neutral') return null;

  return (
    existingItems.find(
      (item) =>
        item.status === 'owned' &&
        normalizeToken(item.sub_category) === targetSub &&
        normalizeColor(item.color) === targetColor
    ) ?? null
  );
}

/**
 * Returns the tailoring badge for bottomwear with standard 30"-32" inseam
 * OR unspecified regular length on jeans/chinos/formal_trousers.
 */
export function getHemBadge(
  category: string,
  inseamIn?: number | null,
  targetInseam: number = 26.5,
  subCategory?: string | null,
  isHemmed: boolean = false
): string | null {
  if (category !== 'bottom' || isHemmed) return null;
  if (inseamIn !== null && inseamIn !== undefined) {
    if (inseamIn >= 30 && inseamIn <= 32) {
      return `Hem to ~${targetInseam}" (keep original hem)`;
    }
    return null;
  }
  const sub = normalizeToken(subCategory);
  if (sub && HEM_ELIGIBLE_SUBCATEGORIES.has(sub)) {
    return `Hem to ~${targetInseam}" (keep original hem)`;
  }
  return null;
}

export function evaluateSuitability(
  product: CandidateProduct,
  profile: UserProfile,
  gaps: GapReportItem[] = []
): FitEvaluation {
  const flags: string[] = [];
  const badges: string[] = [];

  const text = normalizeToken(`${product.name ?? ''} ${product.fit ?? ''} ${product.rise ?? ''}`);
  const avoidSet = new Set([
    ...HARD_AVOID_FITS,
    ...(profile.avoid_fits ?? []).map(normalizeToken),
  ]);
  const preferredSet = new Set((profile.preferred_fits ?? []).map(normalizeToken));

  let fitScore = 72;
  const hitAvoids = Array.from(avoidSet).filter(
    (avoid) => avoid && (text.includes(avoid) || normalizeToken(product.fit) === avoid || normalizeToken(product.rise) === avoid)
  );

  if (hitAvoids.length > 0) {
    fitScore -= 30 * hitAvoids.length;
    for (const avoid of hitAvoids) {
      flags.push(`Avoid fit/cut: ${avoid.replace(/_/g, ' ')}`);
    }
  } else {
    const positiveSet = new Set([...preferredSet, ...POSITIVE_FIT_TOKENS]);
    const matchedPositives = Array.from(positiveSet).filter(
      (token) =>
        normalizeToken(product.fit) === token ||
        normalizeToken(product.rise) === token ||
        text.includes(token)
    );
    if (matchedPositives.length > 0) {
      fitScore = Math.min(100, 90 + matchedPositives.length * 3);
      badges.push(`Great fit: ${matchedPositives[0].replace(/_/g, ' ')}`);
    }
  }

  fitScore = Math.max(0, Math.min(100, fitScore));

  // Hem badge for 30"-32" inseam or unspecified regular-length bottomwear (unless already hemmed)
  const hemBadge = getHemBadge(
    product.category,
    product.inseam_in,
    profile.target_inseam || 26.5,
    product.sub_category,
    Boolean(product.is_hemmed)
  );
  if (hemBadge) {
    badges.push(hemBadge);
  }

  // Color + rolling undertone scoring
  const color = normalizeColor(product.color);
  const boostInfo = getUndertoneBoostInfo(profile.undertone_scores);
  let colorScore = 70;

  if (boostInfo.dominant === 'warm' && WARM_BOOST_COLORS.has(color)) {
    colorScore = boostInfo.boostPercent === 15 ? 95 : 85;
    badges.push(`Warm undertone match (${color.replace(/_/g, ' ')})`);
  } else if (boostInfo.dominant === 'cool' && COOL_BOOST_COLORS.has(color)) {
    colorScore = boostInfo.boostPercent === 15 ? 95 : 85;
    badges.push(`Cool undertone match (${color.replace(/_/g, ' ')})`);
  } else if (['white', 'navy', 'charcoal', 'beige', 'cream', 'olive'].includes(color)) {
    colorScore = 80;
  }

  const affinityHits = profile.color_affinity?.[color] ?? 0;
  // Avoid echo-chamber bias: do NOT boost colors just because you already wear them often.
  // Instead, nudge gently toward variety when one color dominates check-ins.
  if (affinityHits >= 4) {
    badges.push(`Worn often (${affinityHits}×) — try another shade for variety`);
  }

  // Budget score against monthly_budget (default ₹1,700)
  const budget = Math.max(1, profile.monthly_budget || 1700);
  let budgetScore = 75;
  if (product.price !== null && product.price !== undefined && product.price > 0) {
    if (product.price <= budget * 0.7) {
      budgetScore = 95;
    } else if (product.price <= budget) {
      budgetScore = 82;
    } else if (product.price <= budget * 1.25) {
      budgetScore = 58;
      flags.push(`Slightly over ₹${budget} budget`);
    } else {
      budgetScore = 30;
      flags.push(`Exceeds ₹${budget} monthly budget`);
    }
  }

  // Gap-fill bonus
  const matchingGap = gaps.find(
    (g) => g.isMissing && g.category === product.category
  );
  const gapBonus = matchingGap ? 10 : 0;
  if (matchingGap) {
    badges.push(`Fills gap: ${matchingGap.label}`);
  }

  const weighted =
    fitScore * 0.45 + colorScore * 0.3 + budgetScore * 0.25 + gapBonus;
  const score = Math.max(0, Math.min(100, Math.round(weighted)));

  let verdict: FitEvaluation['verdict'] = 'consider';
  if (hitAvoids.length > 0 || score < 50) {
    verdict = 'avoid';
  } else if (score >= 78) {
    verdict = 'strong_buy';
  }

  return {
    score,
    fitScore,
    colorScore,
    budgetScore,
    gapBonus,
    flags,
    badges,
    verdict,
    hemBadge,
  };
}
