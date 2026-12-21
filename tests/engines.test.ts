import { describe, expect, it } from 'vitest';
import { isValidAppKey } from '../api/_auth';
import {
  evaluateSuitability,
  findDuplicateOwnedItem,
  getHemBadge,
} from '../src/features/advisor/fitRules';
import { extractSharedProductUrl } from '../src/features/ingestion/ShareHandler';
import { detectCapsuleGaps } from '../src/features/advisor/gapDetector';
import { generateOutfitSuggestions } from '../src/features/pairing/colorMatrix';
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
    expect(pairs[0].baseScore).toBe(100);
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
