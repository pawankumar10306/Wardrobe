import React, { useRef, useState } from 'react';
import { Camera, ImagePlus } from 'lucide-react';

interface CameraCaptureProps {
  onCapture: (file: File) => void;
  facing?: 'user' | 'environment';
  label?: string;
  cameraLabel?: string;
  galleryLabel?: string;
  hint?: string;
  disabled?: boolean;
  compact?: boolean;
}

/**
 * Dual-input picker for reliable Android Chrome / PWA behavior:
 * Android 13+'s Photo Picker omits the camera option when `capture` is missing,
 * so we provide a dedicated camera input (`capture={facing}`) alongside a gallery input.
 */
export const CameraCapture: React.FC<CameraCaptureProps> = ({
  onCapture,
  facing = 'environment',
  cameraLabel,
  galleryLabel = 'Gallery',
  hint = 'Or drop an image here',
  disabled = false,
  compact = false,
}) => {
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const resolvedCameraLabel = cameraLabel ?? (facing === 'user' ? 'Take Selfie' : 'Take Photo');

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onCapture(file);
    }
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (disabled) return;
    const file = Array.from(e.dataTransfer.files).find((f) => f.type.startsWith('image/'));
    if (file) onCapture(file);
  };

  const inputs = (
    <>
      {/* Dedicated camera input — opens native Android front/rear camera directly */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture={facing}
        onChange={handleChange}
        className="hidden"
      />
      {/* Dedicated gallery/file input — opens photo picker / files */}
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        onChange={handleChange}
        className="hidden"
      />
    </>
  );

  if (compact) {
    return (
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`flex items-center gap-2 ${dragging ? 'rounded-xl ring-2 ring-cognac/40' : ''}`}
      >
        {inputs}
        <button
          type="button"
          disabled={disabled}
          onClick={() => cameraInputRef.current?.click()}
          className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-cognac px-3 text-xs font-semibold text-cream shadow-sm transition hover:bg-cognac-dark active:scale-[0.98] disabled:opacity-50"
        >
          <Camera className="h-3.5 w-3.5 shrink-0" />
          <span>{resolvedCameraLabel}</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() => galleryInputRef.current?.click()}
          className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-sand bg-linen/70 px-3 text-xs font-semibold text-espresso transition hover:border-clay hover:bg-oat/60 active:scale-[0.98] disabled:opacity-50"
        >
          <ImagePlus className="h-3.5 w-3.5 shrink-0 text-cognac" />
          <span>{galleryLabel}</span>
        </button>
      </div>
    );
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
      className={`rounded-2xl border-2 border-dashed p-3 transition ${
        dragging ? 'border-cognac bg-cognac-soft/60' : 'border-sand bg-linen/70'
      }`}
    >
      {inputs}

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={disabled}
          onClick={() => cameraInputRef.current?.click()}
          className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-cognac px-3 py-3 text-xs font-semibold text-cream shadow-sm transition hover:bg-cognac-dark active:scale-[0.98] disabled:opacity-50"
        >
          <Camera className="h-4 w-4 shrink-0" />
          <span>{resolvedCameraLabel}</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() => galleryInputRef.current?.click()}
          className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-sand bg-cream px-3 py-3 text-xs font-semibold text-espresso shadow-cozy transition hover:border-clay hover:bg-oat/60 active:scale-[0.98] disabled:opacity-50"
        >
          <ImagePlus className="h-4 w-4 shrink-0 text-cognac" />
          <span>{galleryLabel}</span>
        </button>
      </div>

      <p className="mt-2 text-center text-[11px] text-taupe">{hint}</p>
    </div>
  );
};
