import React, { useEffect, useState } from 'react';
import { KeyRound, Lock, Loader2, AlertCircle, Eye, EyeOff, Shirt } from 'lucide-react';
import {
  clearStoredAccessKey,
  fetchWardrobeState,
  getStoredAccessKey,
  readBootstrapCache,
  setStoredAccessKey,
  setUnauthorizedHandler,
  writeBootstrapCache,
} from '../lib/supabase';
import type { WardrobeBootstrap } from '../lib/types';

interface AuthGateProps {
  children: (ctx: {
    initialData: WardrobeBootstrap;
    isSyncing: boolean;
    onLock: () => void;
  }) => React.ReactNode;
}

export const AuthGate: React.FC<AuthGateProps> = ({ children }) => {
  const [inputKey, setInputKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [data, setData] = useState<WardrobeBootstrap | null>(() => {
    return getStoredAccessKey() ? readBootstrapCache() : null;
  });
  const [checking, setChecking] = useState(() => {
    const saved = getStoredAccessKey();
    return Boolean(saved) && !readBootstrapCache();
  });
  const [isSyncing, setIsSyncing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

    const hadCache = Boolean(readBootstrapCache());
    if (hadCache) {
      setIsSyncing(true);
    }

    fetchWardrobeState(saved)
      .then((res) => {
        writeBootstrapCache(res);
        setData(res);
        setError(null);
      })
      .catch((err: Error) => {
        // Keep cached UI if offline/network timeout; only lock on auth errors
        if (err.message.toLowerCase().includes('unauthorized') || !hadCache) {
          clearStoredAccessKey();
          setData(null);
          setError(err.message || 'Could not verify saved key.');
        }
      })
      .finally(() => {
        setChecking(false);
        setIsSyncing(false);
      });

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
      writeBootstrapCache(res);
      setData(res);
    } catch (err) {
      setError((err as Error).message || 'Invalid access key.');
    } finally {
      setSubmitting(false);
    }
  };

  if (checking) {
    return (
      <div className="min-h-screen bg-linen pb-24">
        <header className="border-b border-sand/80 bg-cream/90">
          <div className="mx-auto flex max-w-lg items-center justify-between px-4 py-3">
            <div className="space-y-1.5">
              <div className="h-5 w-24 animate-pulse rounded-lg bg-oat" />
              <div className="h-3 w-36 animate-pulse rounded-md bg-oat/70" />
            </div>
            <div className="h-9 w-20 animate-pulse rounded-xl bg-oat" />
          </div>
        </header>
        <main className="mx-auto max-w-lg space-y-3.5 px-4 py-4">
          <div className="flex gap-2">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-7 w-16 animate-pulse rounded-full bg-oat" />
            ))}
          </div>
          <div className="grid grid-cols-2 items-start gap-3">
            {[
              ['aspect-square', 'aspect-[2/3]'],
              ['aspect-[2/3]', 'aspect-[4/3]'],
            ].map((colAspects, colIdx) => (
              <div key={colIdx} className="flex min-w-0 flex-col gap-3">
                {colAspects.map((aspectClass, idx) => (
                  <div
                    key={idx}
                    className="overflow-clip rounded-2xl border border-sand/60 bg-cream"
                  >
                    <div className={`${aspectClass} animate-pulse bg-oat/60`} />
                    <div className="space-y-2 p-3">
                      <div className="h-3.5 w-3/4 animate-pulse rounded bg-oat" />
                      <div className="h-3 w-1/2 animate-pulse rounded bg-oat/70" />
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </main>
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

  return <>{children({ initialData: data, isSyncing, onLock: handleLock })}</>;
};
