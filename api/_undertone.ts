/**
 * Self-contained check-in vote logic for Vercel API routes.
 * Mirrors `src/features/undertone/rollingScore.ts`'s `applyCheckInVote` without
 * cross-directory `api -> src` imports (same constraint as `_normalize.ts`).
 * Keep both copies in sync if the vote formula changes.
 */

type Undertone = 'warm' | 'cool' | 'neutral';

interface UndertoneScores {
  warm: number;
  cool: number;
  neutral: number;
  sample_count: number;
}

export function applyCheckInVote(
  currentScores: Partial<UndertoneScores> | null | undefined,
  currentAffinity: Record<string, number> | null | undefined,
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
  const scores = currentScores ?? {};
  const affinity = currentAffinity ?? {};

  if (result.lighting_quality === 'poor') {
    return {
      nextScores: {
        warm: Number(scores.warm ?? 0),
        cool: Number(scores.cool ?? 0),
        neutral: Number(scores.neutral ?? 0),
        sample_count: Number(scores.sample_count ?? 0),
      },
      nextAffinity: { ...affinity },
      ignored: true,
    };
  }

  const weight = Math.max(0, Math.min(1, Number(result.confidence ?? 0.5)));
  const nextScores: UndertoneScores = {
    warm: Number(scores.warm ?? 0),
    cool: Number(scores.cool ?? 0),
    neutral: Number(scores.neutral ?? 0),
    sample_count: Number(scores.sample_count ?? 0) + 1,
  };
  nextScores[result.detected_undertone] = Number(
    (nextScores[result.detected_undertone] + weight).toFixed(2)
  );

  const nextAffinity: Record<string, number> = { ...affinity };
  for (const raw of result.detected_colors) {
    const color = raw.toLowerCase().trim();
    if (color) {
      nextAffinity[color] = Number(nextAffinity[color] ?? 0) + 1;
    }
  }

  return { nextScores, nextAffinity, ignored: false };
}
