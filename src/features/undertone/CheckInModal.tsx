import React, { useState } from 'react';
import { ShieldCheck, Loader2, SunMedium, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { CameraCapture } from '../../components/CameraCapture';
import { processCheckInSelfie } from '../ingestion/imageProcessor';
import { analyzeCheckInSelfie, submitCheckIn } from '../../lib/supabase';
import { getUndertoneBoostInfo } from './rollingScore';
import type { CheckInAnalysisResult, CheckInLog, UserProfile } from '../../lib/types';

interface CheckInModalProps {
  profile: UserProfile;
  recentCheckIns: CheckInLog[];
  onUpdated: (profile: UserProfile, log: CheckInLog) => void;
}

export const CheckInModal: React.FC<CheckInModalProps> = ({
  profile,
  recentCheckIns,
  onUpdated,
}) => {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<{
    analysis: CheckInAnalysisResult;
    ignored: boolean;
    sizeKB: number;
  } | null>(null);

  const boostInfo = getUndertoneBoostInfo(profile.undertone_scores);
  const totalScore = Math.max(
    0.01,
    Number(profile.undertone_scores.warm || 0) +
      Number(profile.undertone_scores.cool || 0) +
      Number(profile.undertone_scores.neutral || 0)
  );

  const handleSelfie = async (file: File) => {
    setBusy(true);
    setError(null);
    setLastResult(null);
    setStatus('Compressing selfie (1024px, no bg removal)…');

    let base64Payload: string | null = null;
    try {
      const processed = await processCheckInSelfie(file);
      base64Payload = processed.base64;

      setStatus(`Checking white balance & undertone (${processed.sizeKB} KB)…`);
      const analysis = await analyzeCheckInSelfie(base64Payload, processed.mimeType);

      // Immediately discard base64 reference after API returns JSON
      base64Payload = null;

      setStatus('Updating rolling undertone score…');
      const saved = await submitCheckIn(analysis);
      onUpdated(saved.profile, saved.log);
      setLastResult({ analysis, ignored: saved.ignored, sizeKB: processed.sizeKB });
      setStatus(null);
    } catch (err) {
      base64Payload = null;
      setError((err as Error).message || 'Check-in failed.');
      setStatus(null);
    } finally {
      base64Payload = null;
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Privacy Banner */}
      <div className="flex items-start gap-2.5 rounded-2xl border border-teal-200 bg-teal-50 p-3.5 text-xs text-teal-900">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-teal-700" />
        <div>
          <p className="font-semibold">Ephemeral Selfie Analysis</p>
          <p className="text-teal-800/80">
            Photos are resized in your browser, analyzed in memory by Gemini 2.5 Flash, and discarded
            immediately. Nothing is ever stored.
          </p>
        </div>
      </div>

      {/* Capture Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-3 flex items-center gap-2">
          <SunMedium className="h-4 w-4 text-amber-500" />
          <h2 className="text-sm font-semibold text-slate-900">Daily Undertone Check-In</h2>
        </div>
        <p className="mb-3 text-xs text-slate-500">
          Stand in natural daylight near a white wall or neutral object for accurate white balance.
        </p>

        <CameraCapture
          onCapture={handleSelfie}
          facing="user"
          label="Mirror Selfie"
          disabled={busy}
        />

        {busy && status && (
          <div className="mt-3 flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-700">
            <Loader2 className="h-4 w-4 animate-spin text-teal-700" />
            <span>{status}</span>
          </div>
        )}

        {error && (
          <div className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</div>
        )}

        {lastResult && (
          <div
            className={`mt-3 space-y-1.5 rounded-xl p-3 text-xs ${
              lastResult.ignored
                ? 'bg-amber-50 text-amber-900'
                : 'bg-emerald-50 text-emerald-900'
            }`}
          >
            <div className="flex items-center gap-1.5 font-semibold">
              {lastResult.ignored ? (
                <>
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>Poor lighting detected — vote ignored</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>
                    Voted {lastResult.analysis.detected_undertone} (
                    {Math.round(lastResult.analysis.confidence * 100)}% conf)
                  </span>
                </>
              )}
            </div>
            <p>{lastResult.analysis.white_balance_note}</p>
            <p className="text-[11px] opacity-75">
              Lighting: {lastResult.analysis.lighting_quality} · Payload: {lastResult.sizeKB} KB
              (discarded)
            </p>
          </div>
        )}
      </div>

      {/* Rolling Undertone Scores */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">Rolling Undertone Calibration</h3>
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-semibold text-slate-700">
            {boostInfo.boostPercent > 0 ? `+${boostInfo.boostPercent}% boost` : '0% boost'}
          </span>
        </div>

        <div className="space-y-2.5">
          {(['warm', 'cool', 'neutral'] as const).map((tone) => {
            const val = Number(profile.undertone_scores[tone] ?? 0);
            const pct = boostInfo.sampleCount === 0 ? 0 : Math.min(100, Math.round((val / totalScore) * 100));
            const barColor =
              tone === 'warm'
                ? 'bg-amber-500'
                : tone === 'cool'
                  ? 'bg-sky-500'
                  : 'bg-slate-500';
            return (
              <div key={tone} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="font-medium capitalize text-slate-700">{tone}</span>
                  <span className="text-slate-500">{val.toFixed(2)} pts</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                  <div className={`h-full rounded-full ${barColor}`} style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
        </div>

        <p className="mt-3 text-[11px] text-slate-500">
          {boostInfo.sampleCount} valid check-ins logged. +15% boost unlocks once samples ≥ 5 and
          one undertone leads by &gt; 2.0 pts.
        </p>
      </div>

      {/* Latest Lighting Metadata (no photos, no calendar) */}
      {recentCheckIns.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
            Recent Calibrations
          </h3>
          <div className="space-y-1.5">
            {recentCheckIns.slice(0, 5).map((log) => (
              <div
                key={log.id}
                className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs"
              >
                <span className="font-medium capitalize text-slate-800">
                  {log.detected_undertone} ({Math.round(log.confidence * 100)}%)
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-medium capitalize ${
                    log.lighting_quality === 'poor'
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-emerald-100 text-emerald-800'
                  }`}
                >
                  {log.lighting_quality === 'poor' ? 'ignored · poor light' : log.lighting_quality}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
