import React, { useRef } from 'react';
import { Camera } from 'lucide-react';

interface CameraCaptureProps {
  onCapture: (file: File) => void;
  facing?: 'user' | 'environment';
  label?: string;
  disabled?: boolean;
}

/**
 * Single button picker: omitting `capture` lets Android natively show
 * both Camera and Gallery / Files in one sheet.
 */
export const CameraCapture: React.FC<CameraCaptureProps> = ({
  onCapture,
  label = 'Camera / Upload Photo',
  disabled = false,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onCapture(file);
    }
    e.target.value = '';
  };

  return (
    <div>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        onChange={handleChange}
        className="hidden"
      />
      <button
        type="button"
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
        className="flex w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-sand bg-linen/70 px-4 py-6 text-espresso transition hover:border-cognac hover:bg-cognac-soft/50 disabled:opacity-50"
      >
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-cream shadow-cozy">
          <Camera className="h-5 w-5 text-cognac" />
        </div>
        <span className="text-xs font-semibold text-espresso">{label}</span>
        <span className="text-[11px] text-taupe">Opens camera or gallery</span>
      </button>
    </div>
  );
};
