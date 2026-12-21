import { normalizeColor } from '../pairing/colorMatrix';
import { getUndertoneBoostInfo } from '../undertone/rollingScore';
import type { CapsuleSlotId, GapReportItem, UndertoneScores, WardrobeItem } from '../../lib/types';

interface SlotDefinition {
  slot: CapsuleSlotId;
  label: string;
  category: WardrobeItem['category'];
  priority: number;
  targetCount: number;
  suggestedBudgetMax: number;
  warmColors: string[];
  coolColors: string[];
  neutralColors: string[];
  rationale: string;
  matches: (item: WardrobeItem) => boolean;
}

const DARK_COLORS = new Set(['indigo', 'navy', 'black', 'charcoal', 'dark_blue', 'dark_grey']);
const LIGHT_COLORS = new Set(['light_blue', 'white', 'cream', 'beige', 'ice_blue', 'grey']);
const NEUTRAL_CHINO_COLORS = new Set(['beige', 'khaki', 'olive', 'tan', 'stone', 'cream', 'grey', 'charcoal', 'navy']);

const CAPSULE_SLOTS: SlotDefinition[] = [
  {
    slot: 'white_shirt',
    label: 'White Shirt',
    category: 'top',
    priority: 1,
    targetCount: 1,
    suggestedBudgetMax: 1200,
    warmColors: ['cream', 'white'],
    coolColors: ['white'],
    neutralColors: ['white'],
    rationale: 'Highest-versatility anchor across casual and formal outfits.',
    matches: (i) =>
      i.category === 'top' &&
      i.sub_category.includes('shirt') &&
      !i.sub_category.includes('tshirt') &&
      (normalizeColor(i.color) === 'white' || normalizeColor(i.color) === 'cream'),
  },
  {
    slot: 'dark_jeans',
    label: 'Dark Jeans',
    category: 'bottom',
    priority: 2,
    targetCount: 1,
    suggestedBudgetMax: 1600,
    warmColors: ['indigo', 'navy'],
    coolColors: ['charcoal', 'black', 'indigo'],
    neutralColors: ['indigo', 'charcoal'],
    rationale: 'Core slim-tapered bottom that pairs with almost every top.',
    matches: (i) =>
      i.category === 'bottom' &&
      i.sub_category.includes('jean') &&
      DARK_COLORS.has(normalizeColor(i.color)),
  },
  {
    slot: 'everyday_sneakers',
    label: 'Everyday Sneakers',
    category: 'footwear',
    priority: 3,
    targetCount: 1,
    suggestedBudgetMax: 1700,
    warmColors: ['cream', 'white'],
    coolColors: ['white', 'grey'],
    neutralColors: ['white'],
    rationale: 'Clean minimalist sneakers elevate jeans, chinos, and tees.',
    matches: (i) =>
      i.category === 'footwear' &&
      (i.sub_category.includes('sneaker') || i.sub_category.includes('casual')),
  },
  {
    slot: 'neutral_chinos',
    label: 'Neutral Chinos',
    category: 'bottom',
    priority: 4,
    targetCount: 1,
    suggestedBudgetMax: 1500,
    warmColors: ['beige', 'olive', 'khaki'],
    coolColors: ['grey', 'charcoal', 'navy'],
    neutralColors: ['beige', 'khaki', 'olive'],
    rationale: 'Bridges casual and smart-casual occasions effortlessly.',
    matches: (i) =>
      i.category === 'bottom' &&
      i.sub_category.includes('chino') &&
      NEUTRAL_CHINO_COLORS.has(normalizeColor(i.color)),
  },
  {
    slot: 'solid_casual_shirts',
    label: 'Solid Casual Shirts',
    category: 'top',
    priority: 5,
    targetCount: 2,
    suggestedBudgetMax: 1200,
    warmColors: ['olive', 'navy', 'maroon', 'beige'],
    coolColors: ['light_blue', 'charcoal', 'grey'],
    neutralColors: ['navy', 'olive', 'light_blue'],
    rationale: 'Two solid shirts multiply outfit combinations without noise.',
    matches: (i) =>
      i.category === 'top' &&
      i.sub_category.includes('shirt') &&
      !i.sub_category.includes('tshirt') &&
      normalizeColor(i.color) !== 'white',
  },
  {
    slot: 'formal_trousers',
    label: 'Formal Trousers',
    category: 'bottom',
    priority: 6,
    targetCount: 1,
    suggestedBudgetMax: 1500,
    warmColors: ['navy', 'beige', 'charcoal'],
    coolColors: ['charcoal', 'grey', 'black'],
    neutralColors: ['charcoal', 'navy'],
    rationale: 'Essential flat-front slim/straight trousers for interviews & events.',
    matches: (i) =>
      i.category === 'bottom' &&
      (i.sub_category.includes('trouser') || i.sub_category.includes('formal')),
  },
  {
    slot: 'light_jeans',
    label: 'Light Jeans',
    category: 'bottom',
    priority: 7,
    targetCount: 1,
    suggestedBudgetMax: 1600,
    warmColors: ['cream', 'beige', 'light_blue'],
    coolColors: ['light_blue', 'grey'],
    neutralColors: ['light_blue'],
    rationale: 'Great daytime contrast against dark solid tops.',
    matches: (i) =>
      i.category === 'bottom' &&
      i.sub_category.includes('jean') &&
      LIGHT_COLORS.has(normalizeColor(i.color)),
  },
  {
    slot: 'formal_shoes',
    label: 'Formal Shoes',
    category: 'footwear',
    priority: 8,
    targetCount: 1,
    suggestedBudgetMax: 1700,
    warmColors: ['brown', 'tan'],
    coolColors: ['black', 'charcoal'],
    neutralColors: ['black', 'brown'],
    rationale: 'Completes formal trousers and smart-casual office wear.',
    matches: (i) =>
      i.category === 'footwear' &&
      (i.sub_category.includes('formal') ||
        i.sub_category.includes('loafer') ||
        i.sub_category.includes('oxford') ||
        i.sub_category.includes('derby')),
  },
];

export function detectCapsuleGaps(
  items: WardrobeItem[],
  undertoneScores: UndertoneScores
): GapReportItem[] {
  const owned = items.filter((item) => item.status === 'owned');
  const boostInfo = getUndertoneBoostInfo(undertoneScores);

  const report = CAPSULE_SLOTS.map((def): GapReportItem => {
    const ownedCount = owned.filter(def.matches).length;
    const isMissing = ownedCount < def.targetCount;
    const recommendedColors =
      boostInfo.dominant === 'warm'
        ? def.warmColors
        : boostInfo.dominant === 'cool'
          ? def.coolColors
          : def.neutralColors;

    return {
      slot: def.slot,
      label: def.label,
      category: def.category,
      priority: def.priority,
      ownedCount,
      targetCount: def.targetCount,
      isMissing,
      recommendedColors,
      suggestedBudgetMax: def.suggestedBudgetMax,
      rationale: def.rationale,
    };
  });

  // Missing slots first, ordered by capsule priority
  return report.sort((a, b) => {
    if (a.isMissing !== b.isMissing) return a.isMissing ? -1 : 1;
    return a.priority - b.priority;
  });
}
