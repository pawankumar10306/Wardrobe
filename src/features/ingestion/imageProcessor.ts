export interface ProcessedImage {
  blob: Blob;
  base64: string;
  mimeType: string;
  sizeKB: number;
  width: number;
  height: number;
}

const CUTOUT_MAX_DIM = 800;
const CUTOUT_QUALITY = 0.75;
const CUTOUT_SOFT_CAP_BYTES = 120 * 1024;

const SELFIE_MAX_DIM = 1024;
const SELFIE_QUALITY = 0.75;
const SELFIE_SOFT_CAP_BYTES = 180 * 1024;

function loadBitmap(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

function fitDimensions(width: number, height: number, maxDim: number): { width: number; height: number } {
  if (width <= maxDim && height <= maxDim) {
    return { width, height };
  }
  const scale = maxDim / Math.max(width, height);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Canvas compression failed.'));
          return;
        }
        resolve(blob);
      },
      mimeType,
      quality
    );
  });
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx !== -1 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to encode compressed image.'));
    reader.readAsDataURL(blob);
  });
}

async function compressToMaxBytes(
  sourceBlob: Blob,
  maxDim: number,
  initialQuality: number,
  softCapBytes: number,
  preferredMime: 'image/webp' | 'image/jpeg'
): Promise<ProcessedImage> {
  const img = await loadBitmap(sourceBlob);
  const { width, height } = fitDimensions(img.naturalWidth || img.width, img.naturalHeight || img.height, maxDim);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize 2D canvas context.');

  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  let quality = initialQuality;
  let mimeType: string = preferredMime;
  let blob = await canvasToBlob(canvas, mimeType, quality);

  // Fallback to JPEG if browser lacks WebP encoding
  if (preferredMime === 'image/webp' && blob.type !== 'image/webp') {
    mimeType = 'image/jpeg';
    blob = await canvasToBlob(canvas, mimeType, quality);
  }

  // Gently step down quality only if still above the target ceiling
  while (blob.size > softCapBytes && quality > 0.45) {
    quality = Number((quality - 0.1).toFixed(2));
    blob = await canvasToBlob(canvas, mimeType, quality);
  }

  const base64 = await blobToBase64(blob);
  return {
    blob,
    base64,
    mimeType: blob.type || mimeType,
    sizeKB: Math.round((blob.size / 1024) * 10) / 10,
    width,
    height,
  };
}

/**
 * Fast preview + AI tagging image (no background removal).
 * Resizes to max 800px WebP in ~100ms so AI tagging can run immediately in parallel
 * while optional background removal finishes.
 */
export async function prepareFastPreviewImage(file: File | Blob): Promise<ProcessedImage> {
  return compressToMaxBytes(
    file,
    CUTOUT_MAX_DIM,
    CUTOUT_QUALITY,
    CUTOUT_SOFT_CAP_BYTES,
    'image/webp'
  );
}

/**
 * Wardrobe Item Cutout pipeline:
 * 1. Pre-resize input to max 800px BEFORE running WASM background removal (3-5x faster on mobile photos)
 * 2. Strip background using lazy-loaded @imgly/background-removal
 * 3. Export as WebP at quality 0.75 (target: 40-100 KB)
 */
export async function processWardrobeItemImage(
  file: File | Blob,
  onProgress?: (stage: string) => void
): Promise<ProcessedImage> {
  onProgress?.('Preparing image…');
  const preResized = await compressToMaxBytes(
    file,
    CUTOUT_MAX_DIM,
    0.85,
    300 * 1024,
    'image/jpeg'
  );

  onProgress?.('Removing background…');
  const { removeBackground } = await import('@imgly/background-removal');
  const cutoutBlob = await removeBackground(preResized.blob, {
    output: { format: 'image/png' },
  });

  onProgress?.('Compressing to WebP…');
  return compressToMaxBytes(
    cutoutBlob,
    CUTOUT_MAX_DIM,
    CUTOUT_QUALITY,
    CUTOUT_SOFT_CAP_BYTES,
    'image/webp'
  );
}

/**
 * Daily Check-In Selfie pipeline (ephemeral):
 * 1. Do NOT run background removal
 * 2. Resize to max dimension 1024px
 * 3. Export as WebP/JPEG at quality 0.75 (target: 80-150 KB)
 */
export async function processCheckInSelfie(file: File | Blob): Promise<ProcessedImage> {
  return compressToMaxBytes(
    file,
    SELFIE_MAX_DIM,
    SELFIE_QUALITY,
    SELFIE_SOFT_CAP_BYTES,
    'image/webp'
  );
}
