import React, { useEffect, useMemo, useState } from 'react';
import {
  Loader2,
  SunMedium,
  AlertTriangle,
  CheckCircle2,
  Ruler,
  Sparkles,
  Check,
  X,
  Plus,
  ChevronUp,
} from 'lucide-react';
import { CameraCapture } from '../../components/CameraCapture';
import { useToast } from '../../components/Toast';
import { processCheckInSelfie } from '../ingestion/imageProcessor';
import { analyzeCheckInSelfie, submitCheckIn, updateProfile } from '../../lib/supabase';
import { getUndertoneBoostInfo } from './rollingScore';
import type { CheckInAnalysisResult, CheckInLog, Undertone, UserProfile } from '../../lib/types';

interface CheckInModalProps {
  profile: UserProfile;
  recentCheckIns: CheckInLog[];
  onUpdated: (profile: UserProfile, log: CheckInLog) => void;
  onProfileUpdated: (profile: UserProfile) => void;
}

const LOWER_BODY_FITS = [
  'slim_tapered',
  'straight',
  'slim',
  'regular',
  'relaxed',
  'skinny',
  'baggy',
  'pleated',
  'low_rise',
  'mid_rise',
  'high_rise',
  'ankle_length',
];

const UPPER_BODY_FITS = [
  'fitted',
  'slim',
  'regular',
  'relaxed',
  'boxy',
  'oversized',
  'longline',
  'crop',
];

const ALL_PRESET_FITS = Array.from(new Set([...LOWER_BODY_FITS, ...UPPER_BODY_FITS]));

const COLOR_SWATCH: Record<string, string> = {
  olive: '#556B2F',
  cream: '#F4EDE1',
  beige: '#D8C5A5',
  rust: '#A14232',
  navy: '#24344D',
  mustard: '#C59A3D',
  maroon: '#6E2634',
  charcoal: '#3B3E42',
  light_blue: '#9BB9D6',
  white: '#FBFBF8',
  grey: '#8C8F94',
  black: '#242220',
  sage: '#7F9478',
  khaki: '#B8A074',
  brown: '#6B4C35',
  indigo: '#2E4068',
};

const PALETTE_SUGGESTIONS: Record<Undertone | 'pending', string[]> = {
  warm: ['olive', 'cream', 'beige', 'rust', 'navy', 'mustard'],
  cool: ['navy', 'charcoal', 'light_blue', 'maroon', 'white', 'grey'],
  neutral: ['white', 'navy', 'olive', 'beige', 'sage', 'grey'],
  pending: ['navy', 'olive', 'cream', 'light_blue', 'beige', 'maroon'],
};

function formatFitLabel(token: string): string {
  return token.replace(/_/g, ' ');
}

function normalizeFitToken(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s_-]/g, '')
    .replace(/[-\s]+/g, '_');
}

function sameStringSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  return b.every((item) => setA.has(item));
}

export const CheckInModal: React.FC<CheckInModalProps> = ({
  profile,
  recentCheckIns,
  onUpdated,
  onProfileUpdated,
}) => {
  const { showToast } = useToast();

  // Check-in selfie state
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<{
    analysis: CheckInAnalysisResult;
    ignored: boolean;
    sizeKB: number;
  } | null>(null);

  // Editable style profile state
  const [heightCm, setHeightCm] = useState(String(profile.height_cm ?? ''));
  const [weightKg, setWeightKg] = useState(String(profile.weight_kg ?? ''));
  const [waistSize, setWaistSize] = useState(String(profile.waist_size ?? ''));
  const [targetInseam, setTargetInseam] = useState(String(profile.target_inseam ?? ''));
  const [chestIn, setChestIn] = useState(profile.chest_in != null ? String(profile.chest_in) : '');
  const [shoulderIn, setShoulderIn] = useState(
    profile.shoulder_in != null ? String(profile.shoulder_in) : ''
  );
  const [shirtSize, setShirtSize] = useState(profile.shirt_size ?? '');
  const [shoeSizeUk, setShoeSizeUk] = useState(
    profile.shoe_size_uk != null ? String(profile.shoe_size_uk) : ''
  );
  const [monthlyBudget, setMonthlyBudget] = useState(String(profile.monthly_budget ?? ''));
  const [preferredFits, setPreferredFits] = useState<string[]>(profile.preferred_fits ?? []);
  const [avoidFits, setAvoidFits] = useState<string[]>(profile.avoid_fits ?? []);
  const [showAllFits, setShowAllFits] = useState(false);
  const [customFitInput, setCustomFitInput] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  // Keep form in sync if profile refreshes from server
  useEffect(() => {
    setHeightCm(String(profile.height_cm ?? ''));
    setWeightKg(String(profile.weight_kg ?? ''));
    setWaistSize(String(profile.waist_size ?? ''));
    setTargetInseam(String(profile.target_inseam ?? ''));
    setChestIn(profile.chest_in != null ? String(profile.chest_in) : '');
    setShoulderIn(profile.shoulder_in != null ? String(profile.shoulder_in) : '');
    setShirtSize(profile.shirt_size ?? '');
    setShoeSizeUk(profile.shoe_size_uk != null ? String(profile.shoe_size_uk) : '');
    setMonthlyBudget(String(profile.monthly_budget ?? ''));
    setPreferredFits(profile.preferred_fits ?? []);
    setAvoidFits(profile.avoid_fits ?? []);
  }, [
    profile.height_cm,
    profile.weight_kg,
    profile.waist_size,
    profile.target_inseam,
    profile.chest_in,
    profile.shoulder_in,
    profile.shirt_size,
    profile.shoe_size_uk,
    profile.monthly_budget,
    profile.preferred_fits,
    profile.avoid_fits,
  ]);

  const toNullableNum = (raw: string): number | null => {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) && n > 0 ? n : null;
  };

  const isDirty = useMemo(() => {
    return (
      Number(heightCm) !== Number(profile.height_cm) ||
      Number(weightKg) !== Number(profile.weight_kg) ||
      Number(waistSize) !== Number(profile.waist_size) ||
      Number(targetInseam) !== Number(profile.target_inseam) ||
      toNullableNum(chestIn) !== (profile.chest_in ?? null) ||
      toNullableNum(shoulderIn) !== (profile.shoulder_in ?? null) ||
      (shirtSize.trim().toUpperCase() || null) !== (profile.shirt_size?.trim().toUpperCase() || null) ||
      toNullableNum(shoeSizeUk) !== (profile.shoe_size_uk ?? null) ||
      Number(monthlyBudget) !== Number(profile.monthly_budget) ||
      !sameStringSet(preferredFits, profile.preferred_fits ?? []) ||
      !sameStringSet(avoidFits, profile.avoid_fits ?? [])
    );
  }, [
    heightCm,
    weightKg,
    waistSize,
    targetInseam,
    chestIn,
    shoulderIn,
    shirtSize,
    shoeSizeUk,
    monthlyBudget,
    preferredFits,
    avoidFits,
    profile,
  ]);

  const activeFitChips = useMemo(() => {
    const selectedSet = new Set([...preferredFits, ...avoidFits]);
    const presetActive = ALL_PRESET_FITS.filter((f) => selectedSet.has(f));
    const customActive = Array.from(selectedSet).filter((f) => !ALL_PRESET_FITS.includes(f));
    return [...presetActive, ...customActive];
  }, [preferredFits, avoidFits]);

  const customFitChips = useMemo(() => {
    return Array.from(new Set([...preferredFits, ...avoidFits])).filter(
      (f) => !ALL_PRESET_FITS.includes(f)
    );
  }, [preferredFits, avoidFits]);

  const hiddenCount = ALL_PRESET_FITS.filter(
    (f) => !preferredFits.includes(f) && !avoidFits.includes(f)
  ).length;

  const colorAffinityList = useMemo(() => {
    return Object.entries(profile.color_affinity ?? {})
      .filter(([, count]) => Number(count) > 0)
      .sort((a, b) => Number(b[1]) - Number(a[1]));
  }, [profile.color_affinity]);

  const totalColorHits = useMemo(
    () => colorAffinityList.reduce((sum, [, count]) => sum + Number(count), 0),
    [colorAffinityList]
  );

  const dominantWornColor = useMemo(() => {
    if (colorAffinityList.length === 0) return null;
    const [topColor, topCount] = colorAffinityList[0];
    const share = totalColorHits > 0 ? Number(topCount) / totalColorHits : 0;
    if (Number(topCount) >= 4 || (totalColorHits >= 4 && share >= 0.45)) {
      return { color: topColor, count: Number(topCount), pct: Math.round(share * 100) };
    }
    return null;
  }, [colorAffinityList, totalColorHits]);

  const boostInfo = getUndertoneBoostInfo(profile.undertone_scores);
  const totalScore = Math.max(
    0.01,
    Number(profile.undertone_scores.warm || 0) +
      Number(profile.undertone_scores.cool || 0) +
      Number(profile.undertone_scores.neutral || 0)
  );
  const samplesLeftForLock = Math.max(0, 5 - boostInfo.sampleCount);

  const suggestedPalette = useMemo(() => {
    const base = PALETTE_SUGGESTIONS[boostInfo.dominant ?? 'pending'];
    const overWorn = new Set(
      colorAffinityList.filter(([, count]) => Number(count) >= 3).map(([c]) => c)
    );
    // Prioritize colors NOT already over-worn so recommendations encourage variety
    return [...base.filter((c) => !overWorn.has(c)), ...base.filter((c) => overWorn.has(c))];
  }, [boostInfo.dominant, colorAffinityList]);

  const handleSelfie = async (file: File) => {
    setBusy(true);
    setError(null);
    setLastResult(null);
    setStatus('Compressing selfie…');

    let base64Payload: string | null = null;
    try {
      const processed = await processCheckInSelfie(file);
      base64Payload = processed.base64;

      setStatus(`Analyzing lighting & undertone (${processed.sizeKB} KB)…`);
      const analysis = await analyzeCheckInSelfie(base64Payload, processed.mimeType);

      base64Payload = null;

      setStatus('Updating undertone score…');
      const saved = await submitCheckIn(analysis);
      onUpdated(saved.profile, saved.log);
      setLastResult({ analysis, ignored: saved.ignored, sizeKB: processed.sizeKB });
      setStatus(null);
      showToast(
        saved.ignored
          ? { message: 'Poor lighting detected — vote ignored.', variant: 'info' }
          : {
              message: `Check-in logged: ${analysis.detected_undertone} (${Math.round(analysis.confidence * 100)}%)`,
              variant: 'success',
            }
      );
    } catch (err) {
      base64Payload = null;
      const msg = (err as Error).message || 'Check-in failed.';
      setError(msg);
      setStatus(null);
      showToast({ message: msg, variant: 'error' });
    } finally {
      base64Payload = null;
      setBusy(false);
    }
  };

  /**
   * 3-state single-chip cycle:
   * - Unselected -> Green (Preferred)
   * - Green (Preferred) -> Red (Avoid)
   * - Red (Avoid) -> Unselected
   */
  const cycleFitState = (fit: string) => {
    const isPreferred = preferredFits.includes(fit);
    const isAvoid = avoidFits.includes(fit);

    if (!isPreferred && !isAvoid) {
      setPreferredFits((prev) => [...prev, fit]);
    } else if (isPreferred) {
      setPreferredFits((prev) => prev.filter((f) => f !== fit));
      setAvoidFits((prev) => (prev.includes(fit) ? prev : [...prev, fit]));
    } else {
      setAvoidFits((prev) => prev.filter((f) => f !== fit));
    }
  };

  const handleAddCustomFit = () => {
    const token = normalizeFitToken(customFitInput);
    if (!token) return;
    if (!preferredFits.includes(token) && !avoidFits.includes(token)) {
      setPreferredFits((prev) => [...prev, token]);
      showToast({
        message: `Added "${formatFitLabel(token)}" as Preferred — tap again to Avoid.`,
        variant: 'info',
        durationMs: 2600,
      });
    }
    setCustomFitInput('');
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const h = Number(heightCm);
    const w = Number(weightKg);
    const waist = Number(waistSize);
    const inseam = Number(targetInseam);
    const budget = Number(monthlyBudget);

    if (![h, w, waist, inseam, budget].every((n) => Number.isFinite(n) && n > 0)) {
      showToast({
        message: 'Please enter valid positive numbers for measurements & budget.',
        variant: 'error',
      });
      return;
    }

    setSavingProfile(true);
    try {
      const { profile: updated } = await updateProfile({
        height_cm: h,
        weight_kg: w,
        waist_size: waist,
        target_inseam: inseam,
        chest_in: toNullableNum(chestIn),
        shoulder_in: toNullableNum(shoulderIn),
        shirt_size: shirtSize.trim().toUpperCase() || null,
        shoe_size_uk: toNullableNum(shoeSizeUk),
        monthly_budget: Math.round(budget),
        preferred_fits: preferredFits,
        avoid_fits: avoidFits,
      });
      onProfileUpdated(updated);
      showToast({ message: 'Profile saved.', variant: 'success' });
    } catch (err) {
      showToast({
        message: (err as Error).message || 'Could not save profile.',
        variant: 'error',
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const renderChip = (fit: string) => {
    const isPreferred = preferredFits.includes(fit);
    const isAvoid = avoidFits.includes(fit);
    return (
      <button
        key={fit}
        type="button"
        aria-pressed={isPreferred || isAvoid}
        onClick={() => cycleFitState(fit)}
        title={
          isPreferred
            ? 'Tap to mark as Avoid'
            : isAvoid
              ? 'Tap to clear'
              : 'Tap to mark as Preferred'
        }
        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium capitalize transition active:scale-95 ${
          isPreferred
            ? 'bg-sage text-cream shadow-sm'
            : isAvoid
              ? 'bg-rust text-cream shadow-sm'
              : 'bg-oat/80 text-taupe hover:text-espresso'
        }`}
      >
        {isPreferred && <Check className="h-3 w-3 shrink-0" />}
        {isAvoid && <X className="h-3 w-3 shrink-0" />}
        {formatFitLabel(fit)}
      </button>
    );
  };

  const fieldClass =
    'w-full rounded-xl border border-sand bg-linen/70 px-3 py-2 text-xs tabular-nums text-espresso outline-none transition focus:border-cognac focus:bg-cream';

  return (
    <div className="space-y-4">
      {/* Compact Daily Undertone Check-In */}
      <section className="rounded-2xl border border-sand/80 bg-cream p-4 shadow-cozy">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <SunMedium className="h-4 w-4 text-ochre" />
            <h2 className="font-display text-sm font-semibold text-espresso">
              Undertone Check-In
            </h2>
          </div>
          <span className="rounded-full bg-oat px-2.5 py-0.5 text-[10px] font-semibold capitalize text-espresso">
            {boostInfo.dominant
              ? `${boostInfo.dominant} (+${boostInfo.boostPercent}%)`
              : 'Pending'}
          </span>
        </div>

        <CameraCapture
          compact
          onCapture={handleSelfie}
          facing="user"
          cameraLabel="Take Selfie"
          galleryLabel="Gallery"
          disabled={busy}
        />

        <p className="mt-2 text-[11px] text-clay">
          Daylight near a white wall works best. Selfies are analyzed in memory and never stored.
        </p>

        {busy && status && (
          <div className="mt-2.5 flex items-center gap-2 rounded-xl bg-oat/70 px-3 py-2 text-xs text-espresso">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-cognac" />
            <span>{status}</span>
          </div>
        )}

        {error && (
          <div className="mt-2.5 rounded-xl border border-rust/20 bg-rust-soft px-3 py-2 text-xs text-rust">
            {error}
          </div>
        )}

        {lastResult && (
          <div
            className={`mt-2.5 space-y-1 rounded-xl p-2.5 text-xs ${
              lastResult.ignored ? 'bg-ochre-soft text-ochre' : 'bg-sage-soft text-espresso'
            }`}
          >
            <div className="flex items-center gap-1.5 font-semibold">
              {lastResult.ignored ? (
                <>
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>Poor lighting — vote ignored</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-sage" />
                  <span>
                    Voted {lastResult.analysis.detected_undertone} (
                    {Math.round(lastResult.analysis.confidence * 100)}% conf)
                  </span>
                </>
              )}
            </div>
            <p className="text-[11px] text-taupe">{lastResult.analysis.white_balance_note}</p>
          </div>
        )}

        {/* Compact Rolling Undertone Bars */}
        <div className="mt-3.5 space-y-2 border-t border-sand/60 pt-3">
          {(['warm', 'cool', 'neutral'] as const).map((tone) => {
            const val = Number(profile.undertone_scores[tone] ?? 0);
            const pct =
              boostInfo.sampleCount === 0
                ? 0
                : Math.min(100, Math.round((val / totalScore) * 100));
            const barColor =
              tone === 'warm' ? 'bg-ochre' : tone === 'cool' ? 'bg-[#6A889B]' : 'bg-clay';
            return (
              <div key={tone} className="grid grid-cols-[52px_1fr_52px] items-center gap-2 text-[11px]">
                <span className="font-medium capitalize text-espresso">{tone}</span>
                <div className="h-1.5 overflow-hidden rounded-full bg-oat">
                  <div className={`h-full rounded-full ${barColor}`} style={{ width: `${pct}%` }} />
                </div>
                <span className="text-right tabular-nums text-taupe">{val.toFixed(2)} pts</span>
              </div>
            );
          })}
          <p className="pt-0.5 text-[10px] text-clay">
            {boostInfo.boostPercent === 15
              ? `Locked at +15% boost (${boostInfo.sampleCount} valid check-ins).`
              : samplesLeftForLock > 0
                ? `${boostInfo.sampleCount}/5 valid check-ins — ${samplesLeftForLock} more to unlock +15% boost (with >2.0 pt lead).`
                : `${boostInfo.sampleCount} valid check-ins — needs a >2.0 pt lead to lock +15% boost.`}
          </p>
        </div>
      </section>

      {/* Editable Style Profile (Upper + Lower Body) */}
      <form
        onSubmit={handleSaveProfile}
        className="space-y-3.5 rounded-2xl border border-sand/80 bg-cream p-4 shadow-cozy"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Ruler className="h-4 w-4 text-cognac" />
              <h2 className="font-display text-sm font-semibold text-espresso">Style Profile</h2>
            </div>
            <p className="mt-0.5 text-[10px] text-taupe">
              Frame stats, lower &amp; upper body fits, and budget
            </p>
          </div>
          {isDirty && (
            <span className="rounded-full bg-ochre-soft px-2 py-0.5 text-[10px] font-semibold text-ochre">
              Unsaved
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label htmlFor="prof-height" className="mb-1 block text-[11px] font-medium text-taupe">
              Height (cm)
            </label>
            <input
              id="prof-height"
              type="number"
              step="1"
              min="100"
              max="250"
              value={heightCm}
              onChange={(e) => setHeightCm(e.target.value)}
              className={fieldClass}
            />
          </div>
          <div>
            <label htmlFor="prof-weight" className="mb-1 block text-[11px] font-medium text-taupe">
              Weight (kg)
            </label>
            <input
              id="prof-weight"
              type="number"
              step="0.5"
              min="30"
              max="200"
              value={weightKg}
              onChange={(e) => setWeightKg(e.target.value)}
              className={fieldClass}
            />
          </div>
          <div>
            <label htmlFor="prof-waist" className="mb-1 block text-[11px] font-medium text-taupe">
              Waist (in)
            </label>
            <input
              id="prof-waist"
              type="number"
              step="0.5"
              min="22"
              max="60"
              value={waistSize}
              onChange={(e) => setWaistSize(e.target.value)}
              className={fieldClass}
            />
          </div>
          <div>
            <label htmlFor="prof-inseam" className="mb-1 block text-[11px] font-medium text-taupe">
              Target Inseam (in)
            </label>
            <input
              id="prof-inseam"
              type="number"
              step="0.5"
              min="20"
              max="38"
              value={targetInseam}
              onChange={(e) => setTargetInseam(e.target.value)}
              className={fieldClass}
            />
          </div>
          <div>
            <label htmlFor="prof-chest" className="mb-1 block text-[11px] font-medium text-taupe">
              Chest (in) <span className="text-clay">(opt)</span>
            </label>
            <input
              id="prof-chest"
              type="number"
              step="0.5"
              min="26"
              max="60"
              value={chestIn}
              onChange={(e) => setChestIn(e.target.value)}
              placeholder="36"
              className={fieldClass}
            />
          </div>
          <div>
            <label htmlFor="prof-shoulder" className="mb-1 block text-[11px] font-medium text-taupe">
              Shoulder (in) <span className="text-clay">(opt)</span>
            </label>
            <input
              id="prof-shoulder"
              type="number"
              step="0.5"
              min="12"
              max="28"
              value={shoulderIn}
              onChange={(e) => setShoulderIn(e.target.value)}
              placeholder="16.5"
              className={fieldClass}
            />
          </div>
          <div>
            <label htmlFor="prof-shirt" className="mb-1 block text-[11px] font-medium text-taupe">
              Shirt Size <span className="text-clay">(opt)</span>
            </label>
            <input
              id="prof-shirt"
              list="shirt-size-options"
              type="text"
              value={shirtSize}
              onChange={(e) => setShirtSize(e.target.value)}
              placeholder="S / M / 38"
              className={fieldClass}
            />
            <datalist id="shirt-size-options">
              {['XS', 'S', 'M', 'L', 'XL', 'XXL', '36', '38', '40', '42'].map((opt) => (
                <option key={opt} value={opt} />
              ))}
            </datalist>
          </div>
          <div>
            <label htmlFor="prof-shoe" className="mb-1 block text-[11px] font-medium text-taupe">
              Shoe Size UK <span className="text-clay">(opt)</span>
            </label>
            <input
              id="prof-shoe"
              type="number"
              step="0.5"
              min="3"
              max="15"
              value={shoeSizeUk}
              onChange={(e) => setShoeSizeUk(e.target.value)}
              placeholder="8"
              className={fieldClass}
            />
          </div>
        </div>

        <div>
          <label htmlFor="prof-budget" className="mb-1 block text-[11px] font-medium text-taupe">
            Monthly Budget (₹)
          </label>
          <input
            id="prof-budget"
            type="number"
            step="50"
            min="100"
            value={monthlyBudget}
            onChange={(e) => setMonthlyBudget(e.target.value)}
            className={fieldClass}
          />
        </div>

        {/* Single smart 3-state fit chip selector (Upper + Lower + Custom) */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] font-medium text-taupe">Fit Preferences</p>
            <span className="inline-flex items-center gap-2 text-[10px] text-clay">
              <span className="inline-flex items-center gap-0.5 text-sage">
                <span className="h-2 w-2 rounded-full bg-sage" /> 1× Prefer
              </span>
              <span className="inline-flex items-center gap-0.5 text-rust">
                <span className="h-2 w-2 rounded-full bg-rust" /> 2× Avoid
              </span>
              <span>3× Clear</span>
            </span>
          </div>

          {!showAllFits ? (
            <div className="flex flex-wrap gap-1.5">
              {activeFitChips.map(renderChip)}
              <button
                type="button"
                onClick={() => setShowAllFits(true)}
                className="inline-flex items-center gap-1 rounded-full border border-dashed border-sand bg-linen px-2.5 py-1 text-[11px] font-semibold text-cognac transition hover:border-cognac"
              >
                <Plus className="h-3 w-3" /> {hiddenCount > 0 ? `Add / More (${hiddenCount})` : 'Add Custom'}
              </button>
            </div>
          ) : (
            <div className="space-y-2.5 rounded-xl border border-sand/70 bg-linen/70 p-3">
              <div>
                <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-clay">
                  Lower Body
                </p>
                <div className="flex flex-wrap gap-1.5">{LOWER_BODY_FITS.map(renderChip)}</div>
              </div>
              <div>
                <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-clay">
                  Upper Body
                </p>
                <div className="flex flex-wrap gap-1.5">{UPPER_BODY_FITS.map(renderChip)}</div>
              </div>
              {customFitChips.length > 0 && (
                <div>
                  <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-clay">
                    Custom
                  </p>
                  <div className="flex flex-wrap gap-1.5">{customFitChips.map(renderChip)}</div>
                </div>
              )}

              {/* Inline add custom fit */}
              <div className="flex gap-1.5 pt-1">
                <input
                  type="text"
                  value={customFitInput}
                  onChange={(e) => setCustomFitInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCustomFit();
                    }
                  }}
                  placeholder="Add custom fit (e.g. tapered cargo)"
                  className="flex-1 rounded-lg border border-sand bg-cream px-2.5 py-1.5 text-[11px] text-espresso outline-none focus:border-cognac"
                />
                <button
                  type="button"
                  disabled={!customFitInput.trim()}
                  onClick={handleAddCustomFit}
                  className="shrink-0 rounded-lg bg-espresso px-3 py-1.5 text-[11px] font-semibold text-cream transition hover:bg-cognac disabled:opacity-40"
                >
                  Add
                </button>
              </div>

              <button
                type="button"
                onClick={() => setShowAllFits(false)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-cognac hover:text-cognac-dark"
              >
                <ChevronUp className="h-3.5 w-3.5" /> Done editing fits
              </button>
            </div>
          )}

          {activeFitChips.length === 0 && !showAllFits && (
            <p className="text-[11px] text-clay">
              No fits set yet — tap Add / More to choose or add your own.
            </p>
          )}
        </div>

        <button
          type="submit"
          disabled={!isDirty || savingProfile}
          className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-cognac py-2.5 text-xs font-semibold text-cream shadow-sm transition hover:bg-cognac-dark active:scale-[0.99] disabled:opacity-50"
        >
          {savingProfile ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Saving…
            </>
          ) : isDirty ? (
            'Save Profile'
          ) : (
            <>
              <Check className="h-3.5 w-3.5" /> Saved
            </>
          )}
        </button>
      </form>

      {/* Color Variety & Flattering Palette (zero echo-chamber bias) */}
      <section className="space-y-3 rounded-2xl border border-sand/80 bg-cream p-4 shadow-cozy">
        <div>
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-cognac" />
            <h3 className="font-display text-sm font-semibold text-espresso">
              Color Variety &amp; Palette
            </h3>
          </div>
          <p className="mt-0.5 text-[10px] text-taupe">
            Check-in colors are tracked for variety only — they never bias Buy scores
          </p>
        </div>

        <div>
          <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-clay">
            {boostInfo.dominant
              ? `Suits Your ${boostInfo.dominant} Undertone — Try Next`
              : 'Versatile Palette — Try Next'}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {suggestedPalette.map((color) => (
              <span
                key={`pal-${color}`}
                className="inline-flex items-center gap-1.5 rounded-full border border-sand bg-linen px-2.5 py-1 text-[11px] font-medium capitalize text-espresso"
              >
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full border border-espresso/15"
                  style={{ backgroundColor: COLOR_SWATCH[color] ?? '#C8B9A6' }}
                />
                {color.replace(/_/g, ' ')}
              </span>
            ))}
          </div>
        </div>

        {colorAffinityList.length > 0 && (
          <div className="border-t border-sand/60 pt-2.5">
            <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-clay">
              Worn Recently (From Check-Ins)
            </p>
            <div className="flex flex-wrap gap-1.5">
              {colorAffinityList.map(([color, count]) => (
                <span
                  key={color}
                  className="inline-flex items-center gap-1 rounded-full bg-oat/75 px-2.5 py-0.5 text-[11px] font-medium capitalize text-espresso"
                >
                  {color.replace(/_/g, ' ')}
                  <span className="tabular-nums text-[10px] text-taupe">×{count}</span>
                </span>
              ))}
            </div>
            {dominantWornColor && (
              <p className="mt-2 rounded-xl bg-ochre-soft px-2.5 py-1.5 text-[11px] text-ochre">
                <span className="font-semibold capitalize">
                  {dominantWornColor.color.replace(/_/g, ' ')}
                </span>{' '}
                makes up {dominantWornColor.pct}% of your check-ins — mix in shades from the palette
                above for more variety.
              </p>
            )}
          </div>
        )}
      </section>

      {/* Latest Lighting Metadata */}
      {recentCheckIns.length > 0 && (
        <section className="rounded-2xl border border-sand/80 bg-cream p-4 shadow-cozy">
          <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-taupe">
            Recent Calibrations
          </h3>
          <div className="space-y-1.5">
            {recentCheckIns.slice(0, 5).map((log) => (
              <div
                key={log.id}
                className="flex items-center justify-between rounded-xl bg-linen/80 px-3 py-2 text-xs"
              >
                <span className="font-medium capitalize text-espresso">
                  {log.detected_undertone} ({Math.round(log.confidence * 100)}%)
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-medium capitalize ${
                    log.lighting_quality === 'poor'
                      ? 'bg-ochre-soft text-ochre'
                      : 'bg-sage-soft text-sage'
                  }`}
                >
                  {log.lighting_quality === 'poor' ? 'ignored · poor light' : log.lighting_quality}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
