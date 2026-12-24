import type { Undertone, UndertoneScores } from '../../lib/types';

export interface UndertoneBoostInfo {
  dominant: Undertone | null;
  leaderScore: number;
  runnerUpScore: number;
  margin: number;
  sampleCount: number;
  boostPercent: 0 | 5 | 15;
  boostMultiplier: number;
  statusLabel: string;
}

/**
 * Pure undertone rolling score & boost calculator.
 * Rule from Handover.md:
 * - +5% boost for sample_count 1-4
 * - +15% boost once sample_count >= 5 AND one undertone leads by > 2.0 points
 */
export function getUndertoneBoostInfo(scores: UndertoneScores): UndertoneBoostInfo {
  const sampleCount = Math.max(0, Number(scores.sample_count ?? 0));
  const entries: Array<[Undertone, number]> = [
    ['warm', Number(scores.warm ?? 0)],
    ['cool', Number(scores.cool ?? 0)],
    ['neutral', Number(scores.neutral ?? 0)],
  ];
  entries.sort((a, b) => b[1] - a[1]);

  const [dominant, leaderScore] = entries[0];
  const runnerUpScore = entries[1][1];
  const margin = Number((leaderScore - runnerUpScore).toFixed(2));

  if (sampleCount === 0 || leaderScore === 0) {
    return {
      dominant: null,
      leaderScore: 0,
      runnerUpScore: 0,
      margin: 0,
      sampleCount,
      boostPercent: 0,
      boostMultiplier: 1,
      statusLabel: 'Uncalibrated (0 check-ins)',
    };
  }

  if (sampleCount >= 5 && margin > 2.0) {
    return {
      dominant,
      leaderScore,
      runnerUpScore,
      margin,
      sampleCount,
      boostPercent: 15,
      boostMultiplier: 1.15,
      statusLabel: `${dominant} (+15% locked · ${sampleCount} samples)`,
    };
  }

  return {
    dominant,
    leaderScore,
    runnerUpScore,
    margin,
    sampleCount,
    boostPercent: 5,
    boostMultiplier: 1.05,
    statusLabel: `${dominant} (+5% tentative · ${sampleCount} samples)`,
  };
}

// Mirrored by `api/_undertone.ts` (same `api -> src` bundling constraint as
// `_normalize.ts`/`lib/colors.ts`) — keep both copies in sync.
export function applyCheckInVote(
  currentScores: UndertoneScores,
  currentAffinity: Record<string, number>,
  result: {
    detected_undertone: Undertone;
    confidence: number;
    lighting_quality: 'good' | 'mixed' | 'poor';
    detected_colors: string[];
  }
): {
  nextScores: UndertoneScores;
  nextAffinity: Record<string, number>;
  ignored: boolean;
} {
  if (result.lighting_quality === 'poor') {
    return {
      nextScores: { ...currentScores },
      nextAffinity: { ...currentAffinity },
      ignored: true,
    };
  }

  const weight = Math.max(0, Math.min(1, Number(result.confidence ?? 0.5)));
  const nextScores: UndertoneScores = {
    warm: Number(currentScores.warm ?? 0),
    cool: Number(currentScores.cool ?? 0),
    neutral: Number(currentScores.neutral ?? 0),
    sample_count: Number(currentScores.sample_count ?? 0) + 1,
  };
  nextScores[result.detected_undertone] = Number(
    (nextScores[result.detected_undertone] + weight).toFixed(2)
  );

  const nextAffinity: Record<string, number> = { ...currentAffinity };
  for (const raw of result.detected_colors) {
    const color = raw.toLowerCase().trim();
    if (color) {
      nextAffinity[color] = Number(nextAffinity[color] ?? 0) + 1;
    }
  }

  return { nextScores, nextAffinity, ignored: false };
}
