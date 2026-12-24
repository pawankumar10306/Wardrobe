import { describe, expect, it } from 'vitest';
import { isValidAppKey } from '../api/_auth';
import {
  evaluateSuitability,
  findDuplicateOwnedItem,
  getHemBadge,
} from '../src/features/advisor/fitRules';
import { extractSharedProductUrl } from '../src/features/ingestion/ShareHandler';
import { detectCapsuleGaps } from '../src/features/advisor/gapDetector';
import {
  classifyGarmentColor,
  COOL_BOOST_COLORS,
  evaluateCandidateUnlock,
  evaluateCapsuleCoverage,
  evaluateColorHarmony,
  evaluatePatternBalance,
  evaluatePersonalizationRotation,
  evaluateSeasonFabric,
  generateOutfitSuggestions,
  PAIRING_CONFIG,
  WARM_BOOST_COLORS,
} from '../src/features/pairing/colorMatrix';
import { readBootstrapCache } from '../src/lib/supabase';
import { applyCheckInVote, getUndertoneBoostInfo } from '../src/features/undertone/rollingScore';
import type { UserProfile, WardrobeItem } from '../src/lib/types';

const baseProfile: UserProfile = {
  id: 'default',
  height_cm: 163,
  weight_kg: 55,
  waist_size: 30,
  target_inseam: 26.5,
  preferred_fits: ['slim_tapered', 'straight', 'slim'],
  avoid_fits: ['baggy', 'oversized', 'pleated', 'skinny', 'low_rise'],
  undertone_scores: { warm: 0, cool: 0, neutral: 0, sample_count: 0 },
  color_affinity: {},
  monthly_budget: 1700,
};

const makeItem = (overrides: Partial<WardrobeItem>): WardrobeItem => ({
  id: 'id-1',
  name: 'Test Item',
  category: 'top',
  sub_category: 'shirt',
  color: 'white',
  occasion: ['casual'],
  status: 'owned',
  created_at: '2026-01-01T00:00:00Z',
  ...overrides,
});

describe('api/_auth timing-safe verification', () => {
  it('accepts exact matching key and rejects mismatches or missing keys', () => {
    expect(isValidAppKey('super-secret-key', 'super-secret-key')).toBe(true);
    expect(isValidAppKey('super-secret-kez', 'super-secret-key')).toBe(false);
    expect(isValidAppKey('short', 'super-secret-key')).toBe(false);
    expect(isValidAppKey(undefined, 'super-secret-key')).toBe(false);
    expect(isValidAppKey('anything', undefined)).toBe(false);
  });
});

describe('rollingScore undertone rules', () => {
  it('applies 0%, +5%, and +15% boost thresholds accurately', () => {
    expect(getUndertoneBoostInfo({ warm: 0, cool: 0, neutral: 0, sample_count: 0 }).boostPercent).toBe(0);
    expect(getUndertoneBoostInfo({ warm: 1.5, cool: 0.2, neutral: 0, sample_count: 2 }).boostPercent).toBe(5);
    expect(getUndertoneBoostInfo({ warm: 3.0, cool: 1.2, neutral: 0.5, sample_count: 5 }).boostPercent).toBe(5);
    expect(getUndertoneBoostInfo({ warm: 3.5, cool: 1.2, neutral: 0.5, sample_count: 5 }).boostPercent).toBe(15);
  });

  it('ignores poor lighting check-ins', () => {
    const res = applyCheckInVote(
      { warm: 1.0, cool: 0, neutral: 0, sample_count: 1 },
      { olive: 1 },
      {
        detected_undertone: 'cool',
        confidence: 0.9,
        lighting_quality: 'poor',
        detected_colors: ['black'],
      }
    );
    expect(res.ignored).toBe(true);
    expect(res.nextScores.sample_count).toBe(1);
    expect(res.nextScores.cool).toBe(0);
    expect(res.nextAffinity.black).toBeUndefined();
  });
});

describe('fitRules suitability scorer', () => {
  it('penalizes avoid fits and emits hem badge for 30"-32" bottoms', () => {
    const ev = evaluateSuitability(
      {
        name: 'Baggy Low Rise Jeans',
        category: 'bottom',
        sub_category: 'jeans',
        color: 'indigo',
        fit: 'baggy',
        rise: 'low_rise',
        inseam_in: 31,
        price: 2500,
      },
      baseProfile
    );
    expect(ev.verdict).toBe('avoid');
    expect(ev.hemBadge).toBe('Hem to ~26.5" (keep original hem)');
    expect(ev.flags.some((f) => f.includes('baggy'))).toBe(true);
    expect(ev.flags.some((f) => f.includes('low rise'))).toBe(true);
  });

  it('only emits hem badge inside 30-32 inch range for bottoms', () => {
    expect(getHemBadge('bottom', 29.5)).toBeNull();
    expect(getHemBadge('bottom', 30)).toBe('Hem to ~26.5" (keep original hem)');
    expect(getHemBadge('bottom', 32)).toBe('Hem to ~26.5" (keep original hem)');
    expect(getHemBadge('bottom', 33)).toBeNull();
    expect(getHemBadge('top', 31)).toBeNull();
    // Unspecified regular length on jeans/chinos/formal_trousers gets hem badge
    expect(getHemBadge('bottom', null, 26.5, 'jeans')).toBe('Hem to ~26.5" (keep original hem)');
    expect(getHemBadge('bottom', undefined, 26.5, 'chinos')).toBe('Hem to ~26.5" (keep original hem)');
    expect(getHemBadge('bottom', null, 26.5, 'shorts')).toBeNull();
  });

  it('detects duplicate owned items by sub_category + color', () => {
    const existing: WardrobeItem[] = [
      makeItem({ id: 'd1', name: 'Levi Indigo Jeans', sub_category: 'jeans', color: 'dark_blue', status: 'owned' }),
      makeItem({ id: 'd2', name: 'Wishlist Chinos', sub_category: 'chinos', color: 'beige', status: 'wishlist' }),
    ];
    expect(findDuplicateOwnedItem({ sub_category: 'jeans', color: 'navy' }, existing)?.id).toBe('d1');
    // Wishlist items do not trigger owned duplicate warning
    expect(findDuplicateOwnedItem({ sub_category: 'chinos', color: 'beige' }, existing)).toBeNull();
  });

  it('extracts shared URL from Android share_target text or url param', () => {
    expect(
      extractSharedProductUrl('?title=Shirt&text=Check%20this%20out%20https://www.myntra.com/shirts/12345')
    ).toBe('https://www.myntra.com/shirts/12345');
    expect(extractSharedProductUrl('?url=https://www.ajio.com/p/999')).toBe(
      'https://www.ajio.com/p/999'
    );
    expect(extractSharedProductUrl('?title=NoLinkHere')).toBeNull();
  });
});

describe('colorMatrix pairing engine', () => {
  it('uses only owned items and applies warm undertone boost', () => {
    const items: WardrobeItem[] = [
      makeItem({ id: 't1', name: 'Olive Shirt', category: 'top', color: 'olive', status: 'owned' }),
      makeItem({ id: 't2', name: 'Wishlist Shirt', category: 'top', color: 'white', status: 'wishlist' }),
      makeItem({ id: 'b1', name: 'Beige Chinos', category: 'bottom', sub_category: 'chinos', color: 'beige', status: 'owned' }),
      makeItem({ id: 'f1', name: 'White Sneakers', category: 'footwear', sub_category: 'sneakers', color: 'white', status: 'owned' }),
    ];

    const pairs = generateOutfitSuggestions(items, {
      warm: 4.5,
      cool: 1.0,
      neutral: 0.5,
      sample_count: 6,
    });

    expect(pairs.length).toBe(1);
    expect(pairs[0].top.id).toBe('t1');
    expect(pairs[0].undertoneBoostPct).toBe(15);
  });

  it('matches multi-color footwear accent colors into outfit reasoning', () => {
    const items: WardrobeItem[] = [
      makeItem({ id: 't1', name: 'White Shirt', category: 'top', color: 'white', status: 'owned' }),
      makeItem({ id: 'b1', name: 'Navy Chinos', category: 'bottom', sub_category: 'chinos', color: 'navy', status: 'owned' }),
      makeItem({
        id: 'f1',
        name: 'Red Tape Sneakers',
        category: 'footwear',
        sub_category: 'sneakers',
        color: 'white',
        secondary_colors: ['navy', 'grey'],
        status: 'owned',
      }),
    ];

    const pairs = generateOutfitSuggestions(items, baseProfile.undertone_scores);
    expect(pairs.length).toBe(1);
    expect(pairs[0].reasons.some((r) => r.includes('navy'))).toBe(true);
    expect(pairs[0].breakdown).toBeDefined();
    expect(pairs[0].normalizedScore).toBeGreaterThanOrEqual(0);
    expect(pairs[0].normalizedScore).toBeLessThanOrEqual(1);
  });

  it('classifies dark navy, olive, and espresso as chromatic neutrals (not noisy hues)', () => {
    const navy = classifyGarmentColor('navy', '#24344D');
    const olive = classifyGarmentColor('olive', '#556B2F');
    const espresso = classifyGarmentColor('brown', '#4A3728');
    const white = classifyGarmentColor('white', '#FFFFFF');
    const offWhite = classifyGarmentColor('white', '#FBFBF8');

    expect(white.colorClass).toBe('achromatic_neutral');
    expect(offWhite.isNeutral).toBe(true);
    expect(offWhite.isFreeAnchor).toBe(true);
    expect(navy.colorClass).toBe('chromatic_neutral');
    expect(olive.colorClass).toBe('chromatic_neutral');
    expect(espresso.colorClass).toBe('chromatic_neutral');
    expect(navy.isNeutral).toBe(true);
    expect(olive.isNeutral).toBe(true);
    expect(espresso.isNeutral).toBe(true);
  });

  it('penalizes monochrome pairs with < 20% lightness separation relative to >= 20%', () => {
    const flatMono = evaluateColorHarmony(
      makeItem({ id: 't1', color: 'blue', hex_color: '#3A6EA5' }),
      makeItem({ id: 'b1', category: 'bottom', color: 'blue', hex_color: '#326094' })
    );
    const contrastedMono = evaluateColorHarmony(
      makeItem({ id: 't2', color: 'light_blue', hex_color: '#9EC5EA' }),
      makeItem({ id: 'b2', category: 'bottom', color: 'blue', hex_color: '#2C5C96' })
    );

    expect(contrastedMono.score).toBeGreaterThan(flatMono.score);
    expect(contrastedMono.tags).toContain('monochrome-contrast');
    expect(flatMono.tags).toContain('flat-monochrome');
  });

  it('scores all eligible footwear and picks the best match over index 0', () => {
    const items: WardrobeItem[] = [
      makeItem({
        id: 't1',
        name: 'Crisp White Formal Shirt',
        category: 'top',
        sub_category: 'shirt',
        color: 'white',
        occasion: ['formal'],
        status: 'owned',
      }),
      makeItem({
        id: 'b1',
        name: 'Charcoal Formal Trousers',
        category: 'bottom',
        sub_category: 'formal_trousers',
        color: 'charcoal',
        occasion: ['formal'],
        status: 'owned',
      }),
      makeItem({
        id: 's0',
        name: 'Bright Sporty Sneakers',
        category: 'footwear',
        sub_category: 'sneakers',
        color: 'yellow',
        hex_color: '#F5D000',
        occasion: ['sporty'],
        status: 'owned',
      }),
      makeItem({
        id: 's1',
        name: 'Black Oxford Shoes',
        category: 'footwear',
        sub_category: 'formal',
        color: 'black',
        hex_color: '#202020',
        occasion: ['formal'],
        status: 'owned',
      }),
    ];

    const pairs = generateOutfitSuggestions(items, baseProfile.undertone_scores);
    expect(pairs.length).toBe(1);
    expect(pairs[0].footwear?.id).toBe('s1');
    expect(pairs[0].alternateFootwear?.map((s) => s.id)).toEqual(['s0']);
    expect(pairs[0].shoeOptions?.length).toBe(2);
    expect(pairs[0].shoeOptions![0].score).toBeGreaterThan(pairs[0].shoeOptions![1].score);
  });

  it('does not force layers onto every outfit and skips layers in summer', () => {
    const items: WardrobeItem[] = [
      makeItem({ id: 't1', name: 'White Tee', category: 'top', color: 'white', season: ['summer'], fabric: 'linen' }),
      makeItem({ id: 'b1', name: 'Beige Chinos', category: 'bottom', sub_category: 'chinos', color: 'beige', season: ['all_season'] }),
      makeItem({ id: 'l1', name: 'Heavy Wool Jacket', category: 'layer', sub_category: 'jacket', color: 'charcoal', fabric: 'wool', season: ['winter'] }),
      makeItem({ id: 's1', name: 'White Sneakers', category: 'footwear', sub_category: 'sneakers', color: 'white' }),
    ];

    const summerPairs = generateOutfitSuggestions(items, baseProfile.undertone_scores, 'all', 10, {
      activeSeason: 'summer',
    });
    expect(summerPairs.length).toBe(1);
    expect(summerPairs[0].layer).toBeUndefined();
  });

  it('includes multiple viable shoes across diversified outfit suggestions', () => {
    const items: WardrobeItem[] = [
      makeItem({ id: 't1', name: 'White Shirt', category: 'top', color: 'white', occasion: ['casual', 'smart_casual'] }),
      makeItem({ id: 't2', name: 'Navy Shirt', category: 'top', color: 'navy', occasion: ['casual', 'smart_casual'] }),
      makeItem({ id: 'b1', name: 'Beige Chinos', category: 'bottom', sub_category: 'chinos', color: 'beige', occasion: ['casual', 'smart_casual'] }),
      makeItem({ id: 'b2', name: 'Charcoal Chinos', category: 'bottom', sub_category: 'chinos', color: 'charcoal', occasion: ['casual', 'smart_casual'] }),
      makeItem({ id: 's1', name: 'White Sneakers', category: 'footwear', sub_category: 'sneakers', color: 'white', occasion: ['casual', 'smart_casual'] }),
      makeItem({ id: 's2', name: 'Brown Loafers', category: 'footwear', sub_category: 'loafers', color: 'brown', occasion: ['casual', 'smart_casual'] }),
    ];

    const pairs = generateOutfitSuggestions(items, baseProfile.undertone_scores, 'all', 8);
    const uniqueShoes = new Set(pairs.map((p) => p.footwear?.id));
    expect(uniqueShoes.has('s1')).toBe(true);
    expect(uniqueShoes.has('s2')).toBe(true);
  });

  it('degrades gracefully on empty or single-item wardrobes', () => {
    expect(generateOutfitSuggestions([], baseProfile.undertone_scores)).toEqual([]);
    expect(
      generateOutfitSuggestions([makeItem({ id: 'only-top', category: 'top' })], baseProfile.undertone_scores)
    ).toEqual([]);
  });

  it('scores two bold patterns lower than one bold pattern plus solid', () => {
    const twoBold = evaluatePatternBalance([
      makeItem({ id: 't1', pattern: 'striped' }),
      makeItem({ id: 'b1', category: 'bottom', pattern: 'checked' }),
    ]);
    const oneBold = evaluatePatternBalance([
      makeItem({ id: 't2', pattern: 'striped' }),
      makeItem({ id: 'b2', category: 'bottom', pattern: 'solid' }),
    ]);

    expect(oneBold.score).toBeGreaterThan(twoBold.score);
    expect(oneBold.tags).toContain('rule-of-one');
    expect(twoBold.tags).toContain('pattern-clash');
  });

  it('keeps normalized weight budget summing strictly to 1.00 and warm palette aligned', () => {
    const w = PAIRING_CONFIG.weights;
    const total =
      w.occasionFormality +
      w.seasonFabric +
      w.colorHarmony +
      w.patternBalance +
      w.classicStructure +
      w.personalizationRotation;
    expect(total).toBeCloseTo(1.0, 5);
    expect(WARM_BOOST_COLORS.has('rust')).toBe(true);
    expect(WARM_BOOST_COLORS.has('mustard')).toBe(true);
    expect(WARM_BOOST_COLORS.has('maroon')).toBe(true);
    expect(COOL_BOOST_COLORS.has('navy')).toBe(true);
    expect(COOL_BOOST_COLORS.has('maroon')).toBe(true);
  });

  it('does not treat leather/suede footwear as a heavy-fabric layering mismatch (F-5)', () => {
    const res = evaluateSeasonFabric([
      makeItem({ id: 't1', category: 'top', fabric: 'linen', season: ['summer'] }),
      makeItem({ id: 's1', category: 'footwear', sub_category: 'loafers', fabric: 'leather', season: ['all_season'] }),
    ]);
    expect(res.tags).not.toContain('fabric-weight-mismatch');
    expect(res.score).toBe(1);
  });

  it('attaches the occasion-matching compatible layer in winter when multiple layers exist (F-6)', () => {
    const items: WardrobeItem[] = [
      makeItem({ id: 't1', name: 'White Shirt', category: 'top', color: 'white', occasion: ['formal'], season: ['all_season'] }),
      makeItem({ id: 'b1', name: 'Charcoal Trousers', category: 'bottom', sub_category: 'formal_trousers', color: 'charcoal', occasion: ['formal'], season: ['all_season'] }),
      makeItem({ id: 'l-sport', name: 'Sporty Windbreaker', category: 'layer', sub_category: 'jacket', color: 'grey', occasion: ['sporty'], season: ['winter'] }),
      makeItem({ id: 'l-formal', name: 'Navy Blazer', category: 'layer', sub_category: 'blazer', color: 'navy', occasion: ['formal'], season: ['winter'] }),
      makeItem({ id: 's1', name: 'Black Oxfords', category: 'footwear', sub_category: 'formal', color: 'black', occasion: ['formal'], season: ['all_season'] }),
    ];

    const pairs = generateOutfitSuggestions(items, baseProfile.undertone_scores, 'formal', 5, {
      activeSeason: 'winter',
    });
    expect(pairs.length).toBeGreaterThanOrEqual(1);
    expect(pairs[0].layer?.id).toBe('l-formal');
  });

  it('stops color_affinity nudge at 3 hits so it does not conflict with Buy echo-chamber warning (F-10)', () => {
    const items = [makeItem({ id: 't1', color: 'white' })];
    const at3 = evaluatePersonalizationRotation(items, baseProfile.undertone_scores, { white: 3 });
    const at4 = evaluatePersonalizationRotation(items, baseProfile.undertone_scores, { white: 4 });
    expect(at3.score).toBeGreaterThan(at4.score);
  });
});

describe('capsuleAnalysis 3-3-3 module', () => {
  it('computes 3-3-3 capsule coverage and cost-per-new-outfit unlocked', () => {
    const owned: WardrobeItem[] = [
      makeItem({ id: 't1', category: 'top', color: 'white', hex_color: '#FBFBF8' }),
      makeItem({ id: 't2', category: 'top', color: 'navy', hex_color: '#24344D' }),
      makeItem({ id: 'b1', category: 'bottom', sub_category: 'jeans', color: 'indigo', hex_color: '#2E4068' }),
      makeItem({ id: 'b2', category: 'bottom', sub_category: 'chinos', color: 'beige', hex_color: '#D8C5A5' }),
      makeItem({ id: 's1', category: 'footwear', sub_category: 'sneakers', color: 'white', hex_color: '#FBFBF8' }),
    ];

    const coverage = evaluateCapsuleCoverage(owned, baseProfile.undertone_scores);
    expect(coverage.targetOutfits).toBe(27);
    expect(coverage.viableOutfits).toBeGreaterThanOrEqual(4);
    expect(coverage.isCapsuleComplete).toBe(false);

    const unlock = evaluateCandidateUnlock(
      { category: 'top', color: 'olive', hex_color: '#556B2F', price: 1000 },
      owned,
      baseProfile.undertone_scores,
      1700
    );
    expect(unlock.newOutfitsUnlocked).toBe(2);
    expect(unlock.costPerNewOutfit).toBe(500);
    expect(unlock.withinMonthlyBudget).toBe(true);
  });

  it('evaluates candidate layer against ALL owned shoes, not only shoes[0] (F-12)', () => {
    const owned: WardrobeItem[] = [
      makeItem({ id: 't1', category: 'top', color: 'white', occasion: ['formal'] }),
      makeItem({ id: 'b1', category: 'bottom', sub_category: 'formal_trousers', color: 'charcoal', occasion: ['formal'] }),
      makeItem({ id: 's0', category: 'footwear', sub_category: 'sneakers', color: 'yellow', hex_color: '#F5D000', occasion: ['sporty'] }),
      makeItem({ id: 's1', category: 'footwear', sub_category: 'formal', color: 'black', occasion: ['formal'] }),
    ];

    const unlock = evaluateCandidateUnlock(
      { category: 'layer', sub_category: 'blazer', color: 'navy', occasion: ['formal'], price: 1500 },
      owned,
      baseProfile.undertone_scores,
      1700,
      0.85
    );
    // shoes[0] is sporty yellow (fails 0.85 threshold), shoes[1] is formal black (passes)
    expect(unlock.newOutfitsUnlocked).toBe(1);
    expect(unlock.costPerNewOutfit).toBe(1500);
  });
});

describe('bootstrap cache resilience (F-15, F-16)', () => {
  it('defaults missing savedOutfits/recentCheckIns and strips stale signed URLs', () => {
    const store = new Map<string, string>();
    const prevStorage = (globalThis as { localStorage?: Storage }).localStorage;
    (globalThis as { localStorage: Storage }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
      clear: () => void store.clear(),
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      get length() {
        return store.size;
      },
    };

    try {
      store.set(
        'wardrobe_bootstrap_cache_v1',
        JSON.stringify({
          profile: baseProfile,
          items: [makeItem({ id: 'i1', image_url: 'https://example.com/signed.webp' })],
          cachedAt: Date.now() - 2 * 60 * 60 * 1000, // 2h ago (expired)
        })
      );

      const cached = readBootstrapCache();
      expect(cached).not.toBeNull();
      expect(cached?.savedOutfits).toEqual([]);
      expect(cached?.recentCheckIns).toEqual([]);
      expect(cached?.items[0].image_url).toBeNull();
    } finally {
      if (prevStorage) {
        (globalThis as { localStorage: Storage }).localStorage = prevStorage;
      } else {
        delete (globalThis as { localStorage?: Storage }).localStorage;
      }
    }
  });
});

describe('gapDetector capsule inventory', () => {
  it('tracks all 8 core capsule slots and marks filled slots correctly', () => {
    const items: WardrobeItem[] = [
      makeItem({ id: 'w1', category: 'top', sub_category: 'shirt', color: 'white', status: 'owned' }),
      makeItem({ id: 'j1', category: 'bottom', sub_category: 'jeans', color: 'indigo', status: 'owned' }),
      makeItem({ id: 's1', category: 'footwear', sub_category: 'sneakers', color: 'white', status: 'wishlist' }),
    ];
    const gaps = detectCapsuleGaps(items, baseProfile.undertone_scores);
    expect(gaps.length).toBe(8);
    expect(gaps.find((g) => g.slot === 'white_shirt')?.isMissing).toBe(false);
    expect(gaps.find((g) => g.slot === 'dark_jeans')?.isMissing).toBe(false);
    // Wishlist sneakers must NOT satisfy owned gap
    expect(gaps.find((g) => g.slot === 'everyday_sneakers')?.isMissing).toBe(true);
  });
});
