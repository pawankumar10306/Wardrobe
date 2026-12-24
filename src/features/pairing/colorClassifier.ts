/**
 * Module 1: Color Classification & Contrast Module
 *
 * Converts hex/token garment colors into HSL and strictly classifies each color
 * as achromatic neutral, chromatic neutral, or chromatic BEFORE any hue-angle
 * harmony comparison is attempted.
 */

import { COLOR_SWATCH, normalizeColor } from '../../lib/colors';
import { FREE_ANCHOR_TOKENS, PAIRING_CONFIG } from './config';

export interface HSL {
  h: number; // 0-360
  s: number; // 0-100
  l: number; // 0-100
}

export type ColorClass = 'achromatic_neutral' | 'chromatic_neutral' | 'chromatic';

export type VerticalContrastLevel = 'sharp' | 'balanced' | 'flat';

export interface ColorClassification {
  token: string;
  hex: string;
  hsl: HSL;
  colorClass: ColorClass;
  isNeutral: boolean;
  isFreeAnchor: boolean;
  /** Coarse hue family bucket (12 x 30deg bins) for 3-color / bookend checks. */
  hueBucket: number | null;
}

const HEX_PATTERN = /^#?([0-9a-fA-F]{6})$/;

/** Converts a 6-digit hex color string into HSL (h: 0-360, s: 0-100, l: 0-100). */
export function hexToHsl(hexRaw?: string | null): HSL | null {
  if (!hexRaw) return null;
  const match = HEX_PATTERN.exec(hexRaw.trim());
  if (!match) return null;

  const value = match[1];
  const r = parseInt(value.slice(0, 2), 16) / 255;
  const g = parseInt(value.slice(2, 4), 16) / 255;
  const b = parseInt(value.slice(4, 6), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const l = (max + min) / 2;

  let h = 0;
  let s = 0;

  if (delta !== 0) {
    s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min);
    if (max === r) {
      h = ((g - b) / delta + (g < b ? 6 : 0)) * 60;
    } else if (max === g) {
      h = ((b - r) / delta + 2) * 60;
    } else {
      h = ((r - g) / delta + 4) * 60;
    }
  }

  return {
    h: Math.round(h) % 360,
    s: Math.round(s * 1000) / 10,
    l: Math.round(l * 1000) / 10,
  };
}

/** Resolves a garment's hex string using explicit `hex_color` or swatch fallback. */
export function resolveColorHex(colorTokenRaw?: string | null, hexFallback?: string | null): string {
  if (hexFallback && HEX_PATTERN.test(hexFallback.trim())) {
    const clean = hexFallback.trim();
    return clean.startsWith('#') ? clean.toUpperCase() : `#${clean.toUpperCase()}`;
  }
  const token = normalizeColor(colorTokenRaw);
  return COLOR_SWATCH[token] ?? '#C8B9A6';
}

/**
 * Classifies a color strictly in this order to guard against noisy HSL hue
 * readings on dark, pale, or muted garments:
 *   1. Achromatic Neutral: S <= 15%
 *   2. Chromatic Neutral:  S <= 40% AND (L <= 32% OR L >= 70%)
 *   3. Chromatic Color:    everything else
 */
export function classifyColorHsl(hsl: HSL, tokenRaw?: string | null, hex?: string): ColorClassification {
  const token = normalizeColor(tokenRaw);
  const resolvedHex = hex ?? resolveColorHex(token);
  const {
    achromaticMaxSaturation,
    chromaticNeutralMaxSaturation,
    chromaticNeutralDarkMaxLightness,
    chromaticNeutralLightMinLightness,
  } = PAIRING_CONFIG.color;

  let colorClass: ColorClass;
  if (hsl.s <= achromaticMaxSaturation) {
    colorClass = 'achromatic_neutral';
  } else if (
    hsl.s <= chromaticNeutralMaxSaturation &&
    (hsl.l <= chromaticNeutralDarkMaxLightness || hsl.l >= chromaticNeutralLightMinLightness)
  ) {
    colorClass = 'chromatic_neutral';
  } else {
    colorClass = 'chromatic';
  }

  const isNeutral = colorClass !== 'chromatic';
  const isFreeAnchor = FREE_ANCHOR_TOKENS.has(token) || colorClass === 'achromatic_neutral';
  const hueBucket = isNeutral ? null : Math.floor(((hsl.h + 15) % 360) / 30);

  return {
    token,
    hex: resolvedHex,
    hsl,
    colorClass,
    isNeutral,
    isFreeAnchor,
    hueBucket,
  };
}

/** Convenience helper classifying from a garment's `color` token and optional `hex_color`. */
export function classifyGarmentColor(colorTokenRaw?: string | null, hexFallback?: string | null): ColorClassification {
  const hex = resolveColorHex(colorTokenRaw, hexFallback);
  const hsl = hexToHsl(hex) ?? { h: 0, s: 0, l: 50 };
  return classifyColorHsl(hsl, colorTokenRaw, hex);
}

/** Circular hue distance in degrees (0-180). */
export function hueDistance(h1: number, h2: number): number {
  const diff = Math.abs(((h1 - h2) % 360 + 360) % 360);
  return diff > 180 ? 360 - diff : diff;
}

/** Absolute lightness separation on a 0-100 scale. */
export function lightnessSeparation(l1: number, l2: number): number {
  return Math.abs(l1 - l2);
}

/** Vertical contrast classification between top and bottom lightness values. */
export function classifyVerticalContrast(lTop: number, lBottom: number): VerticalContrastLevel {
  const delta = lightnessSeparation(lTop, lBottom);
  if (delta >= PAIRING_CONFIG.color.verticalSharpDeltaL) return 'sharp';
  if (delta >= PAIRING_CONFIG.color.verticalBalancedMinDeltaL) return 'balanced';
  return 'flat';
}

/** Returns true when two color classifications share the same neutral or hue family. */
export function isSameColorFamily(a: ColorClassification, b: ColorClassification): boolean {
  if (a.token !== 'neutral' && a.token === b.token) return true;
  if (a.colorClass === 'achromatic_neutral' && b.colorClass === 'achromatic_neutral') {
    return lightnessSeparation(a.hsl.l, b.hsl.l) <= 20;
  }
  if (a.isNeutral && b.isNeutral) {
    return a.token === b.token || lightnessSeparation(a.hsl.l, b.hsl.l) <= 15 && hueDistance(a.hsl.h, b.hsl.h) <= 25;
  }
  if (!a.isNeutral && !b.isNeutral) {
    return hueDistance(a.hsl.h, b.hsl.h) <= 25;
  }
  return false;
}
