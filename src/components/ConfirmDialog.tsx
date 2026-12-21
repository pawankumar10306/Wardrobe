import React, { useEffect, useRef } from 'react';
import { AlertTriangle } from 'lucide-react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  onConfirm,
  onCancel,
}) => {
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    cancelBtnRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-espresso/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      aria-describedby="confirm-dialog-desc"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="dialog-enter w-full max-w-xs rounded-3xl border border-sand bg-cream p-5 shadow-cozy-lg">
        <div className="mb-3 flex items-start gap-3">
          {destructive && (
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rust-soft text-rust">
              <AlertTriangle className="h-4 w-4" />
            </div>
          )}
          <div>
            <h2
              id="confirm-dialog-title"
              className="font-display text-base font-semibold leading-snug text-espresso"
            >
              {title}
            </h2>
            <p id="confirm-dialog-desc" className="mt-1 text-xs leading-relaxed text-taupe">
              {description}
            </p>
          </div>
        </div>
        <div className="mt-4 flex gap-2">
          <button
            ref={cancelBtnRef}
            type="button"
            onClick={onCancel}
            className="flex-1 rounded-xl border border-sand bg-linen px-3 py-2.5 text-xs font-semibold text-espresso transition hover:bg-oat"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`flex-1 rounded-xl px-3 py-2.5 text-xs font-semibold text-cream shadow-sm transition active:scale-[0.98] ${
              destructive ? 'bg-rust hover:opacity-90' : 'bg-cognac hover:bg-cognac-dark'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
