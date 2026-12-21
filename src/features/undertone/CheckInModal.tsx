import React, { useState } from 'react';
import { ShieldCheck, Loader2, SunMedium, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { CameraCapture } from '../../components/CameraCapture';
import { useToast } from '../../components/Toast';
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
  const { showToast } = useToast();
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

  return (
    <div className="space-y-4">
      {/* Privacy Banner */}
      <div className="flex items-start gap-2.5 rounded-2xl border border-sage/25 bg-sage-soft p-3.5 text-xs text-espresso">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-sage" />
        <div>
          <p className="font-semibold text-sage">Ephemeral Selfie Analysis</p>
          <p className="mt-0.5 text-taupe">
            Photos are resized in your browser, analyzed in memory by Gemini, and discarded
            immediately. Nothing is ever stored.
          </p>
        </div>
      </div>

      {/* Capture Card */}
      <div className="rounded-2xl border border-sand/80 bg-cream p-4 shadow-cozy">
        <div className="mb-2 flex items-center gap-2">
          <SunMedium className="h-4 w-4 text-ochre" />
          <h2 className="font-display text-base font-semibold text-espresso">
            Daily Undertone Check-In
          </h2>
        </div>
        <p className="mb-3 text-xs text-taupe">
          Stand in natural daylight near a white wall or neutral object for accurate white balance.
        </p>

        <CameraCapture
          onCapture={handleSelfie}
          facing="user"
          cameraLabel="Take Selfie"
          galleryLabel="Gallery"
          hint="Opens front camera directly, or pick a recent selfie"
          disabled={busy}
        />

        {busy && status && (
          <div className="mt-3 flex items-center gap-2 rounded-xl bg-oat/70 px-3 py-2 text-xs text-espresso">
            <Loader2 className="h-4 w-4 animate-spin text-cognac" />
            <span>{status}</span>
          </div>
        )}

        {error && (
          <div className="mt-3 rounded-xl border border-rust/20 bg-rust-soft px-3 py-2 text-xs text-rust">
            {error}
          </div>
        )}

        {lastResult && (
          <div
            className={`mt-3 space-y-1.5 rounded-xl p-3 text-xs ${
              lastResult.ignored
                ? 'bg-ochre-soft text-ochre'
                : 'bg-sage-soft text-espresso'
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
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-sage" />
                  <span>
                    Voted {lastResult.analysis.detected_undertone} (
                    {Math.round(lastResult.analysis.confidence * 100)}% conf)
                  </span>
                </>
              )}
            </div>
            <p className="text-taupe">{lastResult.analysis.white_balance_note}</p>
            <p className="text-[11px] text-clay">
              Lighting: {lastResult.analysis.lighting_quality} · Payload: {lastResult.sizeKB} KB
              (discarded)
            </p>
          </div>
        )}
      </div>

      {/* Rolling Undertone Scores */}
      <div className="rounded-2xl border border-sand/80 bg-cream p-4 shadow-cozy">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="font-display text-sm font-semibold text-espresso">
            Rolling Undertone Calibration
          </h3>
          <span className="rounded-full bg-oat px-2.5 py-0.5 text-[10px] font-semibold text-espresso">
            {boostInfo.boostPercent > 0 ? `+${boostInfo.boostPercent}% boost` : '0% boost'}
          </span>
        </div>

        <div className="space-y-2.5">
          {(['warm', 'cool', 'neutral'] as const).map((tone) => {
            const val = Number(profile.undertone_scores[tone] ?? 0);
            const pct =
              boostInfo.sampleCount === 0
                ? 0
                : Math.min(100, Math.round((val / totalScore) * 100));
            const barColor =
              tone === 'warm' ? 'bg-ochre' : tone === 'cool' ? 'bg-[#6A889B]' : 'bg-clay';
            return (
              <div key={tone} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="font-medium capitalize text-espresso">{tone}</span>
                  <span className="tabular-nums text-taupe">{val.toFixed(2)} pts</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-oat">
                  <div className={`h-full rounded-full ${barColor}`} style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
        </div>

        <p className="mt-3 text-[11px] text-clay">
          {boostInfo.sampleCount} valid check-ins logged. +15% boost unlocks once samples ≥ 5 and
          one undertone leads by &gt; 2.0 pts.
        </p>
      </div>

      {/* Latest Lighting Metadata */}
      {recentCheckIns.length > 0 && (
        <div className="rounded-2xl border border-sand/80 bg-cream p-4 shadow-cozy">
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
        </div>
      )}
    </div>
  );
};
