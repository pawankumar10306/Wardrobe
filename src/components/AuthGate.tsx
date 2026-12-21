import React, { useEffect, useState } from 'react';
import { KeyRound, Lock, Loader2, AlertCircle } from 'lucide-react';
import {
  clearStoredAccessKey,
  fetchWardrobeState,
  getStoredAccessKey,
  setStoredAccessKey,
  setUnauthorizedHandler,
} from '../lib/supabase';
import type { WardrobeBootstrap } from '../lib/types';

interface AuthGateProps {
  children: (ctx: { initialData: WardrobeBootstrap; onLock: () => void }) => React.ReactNode;
}

export const AuthGate: React.FC<AuthGateProps> = ({ children }) => {
  const [inputKey, setInputKey] = useState('');
  const [checking, setChecking] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<WardrobeBootstrap | null>(null);

  const handleLock = () => {
    clearStoredAccessKey();
    setData(null);
    setInputKey('');
    setError(null);
  };

  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearStoredAccessKey();
      setData(null);
      setError('Session locked — please re-enter your access key.');
    });

    const saved = getStoredAccessKey();
    if (!saved) {
      setChecking(false);
      return;
    }

    fetchWardrobeState(saved)
      .then((res) => {
        setData(res);
        setError(null);
      })
      .catch((err: Error) => {
        clearStoredAccessKey();
        setError(err.message || 'Could not verify saved key.');
      })
      .finally(() => setChecking(false));

    return () => setUnauthorizedHandler(null);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inputKey.trim();
    if (!trimmed) return;

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetchWardrobeState(trimmed);
      setStoredAccessKey(trimmed);
      setData(res);
    } catch (err) {
      setError((err as Error).message || 'Invalid access key.');
    } finally {
      setSubmitting(false);
    }
  };

  if (checking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="flex flex-col items-center gap-3 text-slate-600">
          <Loader2 className="h-6 w-6 animate-spin text-teal-700" />
          <p className="text-sm font-medium">Unlocking wardrobe…</p>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <form
          onSubmit={handleSubmit}
          className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
        >
          <div className="mb-5 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-slate-900">Wardrobe Access</h1>
              <p className="text-xs text-slate-500">Enter your private passphrase to continue.</p>
            </div>
          </div>

          <label className="mb-2 block text-xs font-medium uppercase tracking-wide text-slate-500">
            Access Key
          </label>
          <div className="relative mb-4">
            <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="password"
              value={inputKey}
              onChange={(e) => setInputKey(e.target.value)}
              placeholder="APP_ACCESS_KEY"
              autoFocus
              className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2.5 pl-10 pr-3 text-sm text-slate-900 outline-none focus:border-teal-600 focus:bg-white focus:ring-2 focus:ring-teal-600/20"
            />
          </div>

          {error && (
            <div className="mb-4 flex items-start gap-2 rounded-xl bg-rose-50 p-3 text-xs text-rose-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || !inputKey.trim()}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 py-2.5 text-sm font-medium text-white transition hover:bg-slate-800 disabled:opacity-50"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Verifying…
              </>
            ) : (
              'Unlock Wardrobe'
            )}
          </button>
        </form>
      </div>
    );
  }

  return <>{children({ initialData: data, onLock: handleLock })}</>;
};
