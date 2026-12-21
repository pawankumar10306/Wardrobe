import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

export type ToastVariant = 'success' | 'error' | 'info';

export interface ToastOptions {
  message: string;
  variant?: ToastVariant;
  durationMs?: number;
  actionLabel?: string;
  onAction?: () => void;
}

interface ToastItem extends Required<Pick<ToastOptions, 'message' | 'variant'>> {
  id: number;
  actionLabel?: string;
  onAction?: () => void;
}

interface ToastContextValue {
  showToast: (opts: ToastOptions | string) => void;
  dismissToast: (id: number) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const idCounter = useRef(0);
  const timers = useRef<Map<number, number>>(new Map());

  const dismissToast = useCallback((id: number) => {
    const timer = timers.current.get(id);
    if (timer) {
      window.clearTimeout(timer);
      timers.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (input: ToastOptions | string) => {
      const opts: ToastOptions = typeof input === 'string' ? { message: input } : input;
      const variant: ToastVariant = opts.variant ?? 'info';
      const durationMs = opts.durationMs ?? (variant === 'error' ? 5000 : 3200);
      const id = ++idCounter.current;

      setToasts((prev) => {
        const next = [...prev, { id, message: opts.message, variant, actionLabel: opts.actionLabel, onAction: opts.onAction }];
        return next.slice(-3);
      });

      const timer = window.setTimeout(() => {
        dismissToast(id);
      }, durationMs);
      timers.current.set(id, timer);
    },
    [dismissToast]
  );

  useEffect(() => {
    const activeTimers = timers.current;
    return () => {
      activeTimers.forEach((timer) => window.clearTimeout(timer));
      activeTimers.clear();
    };
  }, []);

  return (
    <ToastContext.Provider value={{ showToast, dismissToast }}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed inset-x-0 bottom-20 z-[60] flex flex-col items-center gap-2 px-4"
      >
        {toasts.map((toast) => {
          const isError = toast.variant === 'error';
          const isSuccess = toast.variant === 'success';
          return (
            <div
              key={toast.id}
              role={isError ? 'alert' : 'status'}
              className={`toast-enter pointer-events-auto flex w-full max-w-sm items-center gap-2.5 rounded-2xl border px-3.5 py-2.5 text-xs font-medium shadow-cozy-lg backdrop-blur-md ${
                isError
                  ? 'border-rust/30 bg-rust-soft/95 text-rust'
                  : isSuccess
                    ? 'border-sage/30 bg-espresso/95 text-cream'
                    : 'border-sand bg-cream/95 text-espresso'
              }`}
            >
              {isError ? (
                <AlertCircle className="h-4 w-4 shrink-0 text-rust" />
              ) : isSuccess ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#9CC08F]" />
              ) : (
                <Info className="h-4 w-4 shrink-0 text-cognac" />
              )}
              <span className="flex-1 leading-snug">{toast.message}</span>
              {toast.actionLabel && toast.onAction && (
                <button
                  type="button"
                  onClick={() => {
                    toast.onAction?.();
                    dismissToast(toast.id);
                  }}
                  className={`shrink-0 rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
                    isSuccess
                      ? 'bg-cream/15 text-cream hover:bg-cream/25'
                      : 'bg-oat text-espresso hover:bg-sand'
                  }`}
                >
                  {toast.actionLabel}
                </button>
              )}
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => dismissToast(toast.id)}
                className={`shrink-0 rounded-lg p-1 transition ${
                  isSuccess
                    ? 'text-cream/70 hover:bg-cream/15 hover:text-cream'
                    : 'text-clay hover:bg-oat hover:text-espresso'
                }`}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
};

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within ToastProvider');
  }
  return ctx;
}
