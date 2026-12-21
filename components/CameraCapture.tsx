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
        className="flex w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-slate-700 transition hover:border-teal-600 hover:bg-teal-50/40 disabled:opacity-50"
      >
        <Camera className="h-6 w-6 text-teal-700" />
        <span className="text-xs font-semibold">{label}</span>
      </button>
    </div>
  );
};
