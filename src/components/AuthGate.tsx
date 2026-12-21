import React, { useEffect, useState } from 'react';
import { KeyRound, Lock, Loader2, AlertCircle, Eye, EyeOff, Shirt } from 'lucide-react';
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
  const [showKey, setShowKey] = useState(false);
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
      <div className="flex min-h-screen items-center justify-center bg-linen p-6">
        <div className="flex flex-col items-center gap-3 text-taupe">
          <Loader2 className="h-6 w-6 animate-spin text-cognac" />
          <p className="font-display text-sm font-medium text-espresso">Opening your wardrobe…</p>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div
        className="relative flex min-h-screen flex-col items-center justify-center bg-linen bg-cover bg-center bg-no-repeat px-4 py-8 sm:px-6"
        style={{ backgroundImage: "url('/login-bg.jpg')" }}
      >
        <div className="absolute inset-0 bg-gradient-to-b from-espresso/20 via-espresso/30 to-espresso/55" />

        <div className="relative z-10 mb-5 flex flex-col items-center text-center text-cream">
          <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-cognac/90 shadow-cozy-lg ring-1 ring-linen/50 backdrop-blur-sm">
            <Shirt className="h-7 w-7 text-linen" />
          </div>
          <h1 className="font-display text-3xl font-semibold tracking-tight drop-shadow-sm">
            Wardrobe
          </h1>
          <p className="mt-1 text-xs tracking-wide text-linen/95 drop-shadow-sm">
            Personal style, pairing &amp; capsule planner
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="relative z-10 w-full max-w-sm rounded-3xl border border-sand/90 bg-cream/95 p-6 shadow-cozy-lg backdrop-blur-md"
        >
          <div className="mb-5 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-espresso text-cream">
              <Lock className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-semibold leading-tight text-espresso">
                Welcome back
              </h2>
              <p className="text-xs text-taupe">Enter your private passphrase to unlock.</p>
            </div>
          </div>

          <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-taupe">
            Access Key
          </label>
          <div className="relative mb-4">
            <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-clay" />
            <input
              type={showKey ? 'text' : 'password'}
              value={inputKey}
              onChange={(e) => setInputKey(e.target.value)}
              placeholder="Enter passphrase"
              autoFocus
              className="w-full rounded-xl border border-sand bg-linen/70 py-2.5 pl-10 pr-10 text-sm text-espresso outline-none transition focus:border-cognac focus:bg-cream focus:ring-2 focus:ring-cognac/20"
            />
            <button
              type="button"
              onClick={() => setShowKey((s) => !s)}
              aria-label={showKey ? 'Hide key' : 'Show key'}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-clay hover:text-espresso"
            >
              {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>

          {error && (
            <div className="mb-4 flex items-start gap-2 rounded-xl border border-rust/20 bg-rust-soft p-3 text-xs text-rust">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || !inputKey.trim()}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-cognac py-2.5 text-sm font-semibold text-cream shadow-sm transition hover:bg-cognac-dark active:scale-[0.99] disabled:opacity-50"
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
