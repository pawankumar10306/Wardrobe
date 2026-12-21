import React, { useRef } from 'react';
import { Camera, Upload } from 'lucide-react';

interface CameraCaptureProps {
  onCapture: (file: File) => void;
  facing?: 'user' | 'environment';
  label?: string;
  disabled?: boolean;
}

export const CameraCapture: React.FC<CameraCaptureProps> = ({
  onCapture,
  facing = 'environment',
  label = 'Take Photo',
  disabled = false,
}) => {
  const cameraRef = useRef<HTMLInputElement | null>(null);
  const uploadRef = useRef<HTMLInputElement | null>(null);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onCapture(file);
    }
    // Reset input so choosing the same file again still triggers onChange
    e.target.value = '';
  };

  return (
    <div className="grid grid-cols-2 gap-3">
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture={facing}
        onChange={handleChange}
        className="hidden"
      />
      <input
        ref={uploadRef}
        type="file"
        accept="image/*"
        onChange={handleChange}
        className="hidden"
      />
      <button
        type="button"
        disabled={disabled}
        onClick={() => cameraRef.current?.click()}
        className="flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-slate-700 transition hover:border-teal-600 hover:bg-teal-50/40 disabled:opacity-50"
      >
        <Camera className="h-6 w-6 text-teal-700" />
        <span className="text-xs font-semibold">{label}</span>
      </button>
      <button
        type="button"
        disabled={disabled}
        onClick={() => uploadRef.current?.click()}
        className="flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-slate-700 transition hover:border-teal-600 hover:bg-teal-50/40 disabled:opacity-50"
      >
        <Upload className="h-6 w-6 text-slate-600" />
        <span className="text-xs font-semibold">Upload Image</span>
      </button>
    </div>
  );
};
