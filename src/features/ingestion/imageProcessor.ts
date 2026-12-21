import type { ItemCategory } from '../../lib/types';

export interface ProcessedImage {
  blob: Blob;
  base64: string;
  mimeType: string;
  sizeKB: number;
  width: number;
  height: number;
}

export type GarmentBox = [number, number, number, number]; // [ymin, xmin, ymax, xmax] normalized 0-1000

const CUTOUT_MAX_DIM = 800;
const CUTOUT_QUALITY = 0.78;
const CUTOUT_SOFT_CAP_BYTES = 120 * 1024;

const SELFIE_MAX_DIM = 1024;
const SELFIE_QUALITY = 0.75;
const SELFIE_SOFT_CAP_BYTES = 180 * 1024;

const MEDIAPIPE_WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm';
const MEDIAPIPE_CLOTHES_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite';
const CLOTHES_CLASS_INDEX = 4; // 0=bg, 1=hair, 2=body-skin, 3=face-skin, 4=clothes, 5=others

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

async function encodeCanvasToProcessed(
  canvas: HTMLCanvasElement,
  initialQuality: number,
  softCapBytes: number,
  preferredMime: 'image/webp' | 'image/jpeg'
): Promise<ProcessedImage> {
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
    width: canvas.width,
    height: canvas.height,
  };
}

async function compressToMaxBytes(
  sourceBlob: Blob,
  maxDim: number,
  initialQuality: number,
  softCapBytes: number,
  preferredMime: 'image/webp' | 'image/jpeg'
): Promise<ProcessedImage> {
  const img = await loadBitmap(sourceBlob);
  const { width, height } = fitDimensions(
    img.naturalWidth || img.width,
    img.naturalHeight || img.height,
    maxDim
  );

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize 2D canvas context.');

  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  return encodeCanvasToProcessed(canvas, initialQuality, softCapBytes, preferredMime);
}

/**
 * Validates and crops an image to a normalized [ymin, xmin, ymax, xmax] (0-1000) garment box
 * with light breathing room so shopping app UI, head/face, duplicate poses, and other garments
 * are removed BEFORE segmentation.
 */
async function cropToGarmentBox(
  sourceBlob: Blob,
  box?: number[] | null,
  paddingFraction = 0.03
): Promise<HTMLCanvasElement> {
  const img = await loadBitmap(sourceBlob);
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;

  let sx = 0;
  let sy = 0;
  let sw = natW;
  let sh = natH;

  if (Array.isArray(box) && box.length === 4 && box.every((n) => Number.isFinite(n))) {
    const [rawYmin, rawXmin, rawYmax, rawXmax] = box;
    const ymin = Math.max(0, Math.min(1000, rawYmin));
    const xmin = Math.max(0, Math.min(1000, rawXmin));
    const ymax = Math.max(0, Math.min(1000, rawYmax));
    const xmax = Math.max(0, Math.min(1000, rawXmax));

    const bw = xmax - xmin;
    const bh = ymax - ymin;

    // Only apply crop if the returned box is sensible (>= 8% in both dimensions)
    if (bw >= 80 && bh >= 80 && bw <= 995 && bh <= 995) {
      const padX = (bw * paddingFraction) / 1000;
      const padY = (bh * paddingFraction) / 1000;
      const x0 = Math.max(0, xmin / 1000 - padX);
      const y0 = Math.max(0, ymin / 1000 - padY);
      const x1 = Math.min(1, xmax / 1000 + padX);
      const y1 = Math.min(1, ymax / 1000 + padY);
      sx = Math.round(x0 * natW);
      sy = Math.round(y0 * natH);
      sw = Math.max(1, Math.round((x1 - x0) * natW));
      sh = Math.max(1, Math.round((y1 - y0) * natH));
    }
  }

  const { width, height } = fitDimensions(sw, sh, CUTOUT_MAX_DIM);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize 2D canvas context.');

  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, width, height);
  return canvas;
}

/**
 * Strips translucent ghost debris (like faint app UI artifacts left by background removers),
 * sharpens near-opaque garment edges, and tightly auto-trims transparent borders with padding.
 */
function cleanAlphaAndAutoTrim(
  sourceCanvas: HTMLCanvasElement,
  alphaLowThreshold = 95,
  alphaHighThreshold = 205,
  paddingFraction = 0.05
): HTMLCanvasElement {
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const ctx = sourceCanvas.getContext('2d');
  if (!ctx) return sourceCanvas;

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;

  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  const span = Math.max(1, alphaHighThreshold - alphaLowThreshold);

  for (let y = 0; y < h; y++) {
    const rowOffset = y * w * 4;
    for (let x = 0; x < w; x++) {
      const i = rowOffset + x * 4;
      const a = data[i + 3];
      if (a <= alphaLowThreshold) {
        data[i + 3] = 0;
        continue;
      }
      const nextA = a >= alphaHighThreshold ? 255 : Math.round(((a - alphaLowThreshold) / span) * 255);
      data[i + 3] = nextA;
      if (nextA >= 120) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  ctx.putImageData(imgData, 0, 0);

  // If no opaque pixels found, return original canvas untouched
  if (maxX <= minX || maxY <= minY) {
    return sourceCanvas;
  }

  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  const pad = Math.round(Math.max(cropW, cropH) * paddingFraction);
  const outW = cropW + pad * 2;
  const outH = cropH + pad * 2;

  const trimmed = document.createElement('canvas');
  trimmed.width = outW;
  trimmed.height = outH;
  const tctx = trimmed.getContext('2d');
  if (!tctx) return sourceCanvas;

  tctx.clearRect(0, 0, outW, outH);
  tctx.drawImage(sourceCanvas, minX, minY, cropW, cropH, pad, pad, cropW, cropH);

  // Ensure output stays within CUTOUT_MAX_DIM
  if (outW > CUTOUT_MAX_DIM || outH > CUTOUT_MAX_DIM) {
    const { width, height } = fitDimensions(outW, outH, CUTOUT_MAX_DIM);
    const resized = document.createElement('canvas');
    resized.width = width;
    resized.height = height;
    const rctx = resized.getContext('2d');
    if (rctx) {
      rctx.drawImage(trimmed, 0, 0, width, height);
      return resized;
    }
  }
  return trimmed;
}

type ImageSegmenterInstance = import('@mediapipe/tasks-vision').ImageSegmenter;
let segmenterPromise: Promise<ImageSegmenterInstance> | null = null;

async function getClothesSegmenter(): Promise<ImageSegmenterInstance> {
  if (!segmenterPromise) {
    segmenterPromise = (async () => {
      const { FilesetResolver, ImageSegmenter } = await import('@mediapipe/tasks-vision');
      const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
      return ImageSegmenter.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: MEDIAPIPE_CLOTHES_MODEL_URL,
          delegate: 'CPU',
        },
        runningMode: 'IMAGE',
        outputCategoryMask: false,
        outputConfidenceMasks: true,
      });
    })().catch((err) => {
      segmenterPromise = null;
      throw err;
    });
  }
  return segmenterPromise;
}

/**
 * Uses MediaPipe `selfie_multiclass_256x256` to keep ONLY clothing pixels (class 4),
 * stripping background, hair, face, neck, arms, hands, and accessories.
 * Returns null if the image doesn't look like worn clothing (e.g., flat-lay / hanger / shoes).
 */
async function extractClothesOnlyCanvas(
  sourceCanvas: HTMLCanvasElement
): Promise<HTMLCanvasElement | null> {
  const segmenter = await getClothesSegmenter();
  const result = segmenter.segment(sourceCanvas);
  try {
    const masks = result.confidenceMasks;
    if (!masks || masks.length <= CLOTHES_CLASS_INDEX) return null;

    const clothesMask = masks[CLOTHES_CLASS_INDEX];
    const maskW = clothesMask.width;
    const maskH = clothesMask.height;
    const probs = clothesMask.getAsFloat32Array();

    // Check whether meaningful clothing was detected (flat-lays/hangers often return near 0)
    let strongPixels = 0;
    for (let i = 0; i < probs.length; i++) {
      if (probs[i] >= 0.45) strongPixels++;
    }
    const coverage = strongPixels / probs.length;
    if (coverage < 0.05) {
      return null;
    }

    // Build smooth alpha mask canvas at mask resolution
    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = maskW;
    maskCanvas.height = maskH;
    const mctx = maskCanvas.getContext('2d');
    if (!mctx) return null;

    const maskImgData = mctx.createImageData(maskW, maskH);
    const md = maskImgData.data;
    for (let i = 0; i < probs.length; i++) {
      const p = probs[i];
      // Smooth ramp 0.30..0.65 -> 0..255 for clean anti-aliased garment edges
      const alpha =
        p <= 0.3 ? 0 : p >= 0.65 ? 255 : Math.round(((p - 0.3) / 0.35) * 255);
      const idx = i * 4;
      md[idx] = 255;
      md[idx + 1] = 255;
      md[idx + 2] = 255;
      md[idx + 3] = alpha;
    }
    mctx.putImageData(maskImgData, 0, 0);

    // Composite original cropped garment through the clothes-only alpha mask
    const outCanvas = document.createElement('canvas');
    outCanvas.width = sourceCanvas.width;
    outCanvas.height = sourceCanvas.height;
    const octx = outCanvas.getContext('2d');
    if (!octx) return null;

    octx.imageSmoothingEnabled = true;
    octx.imageSmoothingQuality = 'high';
    octx.drawImage(sourceCanvas, 0, 0);
    octx.globalCompositeOperation = 'destination-in';
    octx.drawImage(maskCanvas, 0, 0, outCanvas.width, outCanvas.height);
    octx.globalCompositeOperation = 'source-over';

    return outCanvas;
  } finally {
    result.close();
  }
}

/**
 * Fast preview + AI tagging image (no background removal).
 * Resizes to max 800px WebP in ~100ms so AI tagging + garment_box detection can run first.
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

export interface ProcessGarmentOptions {
  garmentBox?: number[] | null;
  category?: ItemCategory;
  onProgress?: (stage: string) => void;
}

/**
 * Garment-only cutout pipeline:
 * 1. Crop source image to Gemini's `garment_box` (removes shopping UI, head/face, duplicate poses, other garments)
 * 2. For wearable garments (top/bottom/layer): run MediaPipe clothes-only segmentation (drops skin/hair/arms/bg)
 * 3. Fallback to @imgly/background-removal for footwear, flat-lays, hangers, or offline usage
 * 4. Threshold ghost alpha debris + tightly auto-trim transparent borders
 * 5. Export as crisp WebP (max 800px, <= 120 KB)
 */
export async function processWardrobeItemImage(
  file: File | Blob,
  onProgressOrOptions?: ((stage: string) => void) | ProcessGarmentOptions
): Promise<ProcessedImage> {
  const opts: ProcessGarmentOptions =
    typeof onProgressOrOptions === 'function'
      ? { onProgress: onProgressOrOptions }
      : (onProgressOrOptions ?? {});
  const { garmentBox, category, onProgress } = opts;

  onProgress?.('Cropping garment…');
  const croppedCanvas = await cropToGarmentBox(file, garmentBox);

  let segmentedCanvas: HTMLCanvasElement | null = null;

  // Step 2: Clothes-only semantic segmentation for worn garments (not footwear)
  if (category !== 'footwear') {
    onProgress?.('Isolating clothes…');
    try {
      segmentedCanvas = await extractClothesOnlyCanvas(croppedCanvas);
    } catch {
      segmentedCanvas = null;
    }
  }

  // Step 3: Fallback to general background removal for footwear, flat-lays, or if MediaPipe fails
  if (!segmentedCanvas) {
    onProgress?.('Removing background…');
    const preBlob = await canvasToBlob(croppedCanvas, 'image/jpeg', 0.88);
    const { removeBackground } = await import('@imgly/background-removal');
    const cutoutBlob = await removeBackground(preBlob, {
      output: { format: 'image/png' },
    });
    const cutoutImg = await loadBitmap(cutoutBlob);
    const tmpCanvas = document.createElement('canvas');
    tmpCanvas.width = cutoutImg.naturalWidth || cutoutImg.width;
    tmpCanvas.height = cutoutImg.naturalHeight || cutoutImg.height;
    const tctx = tmpCanvas.getContext('2d');
    if (tctx) {
      tctx.drawImage(cutoutImg, 0, 0);
      segmentedCanvas = tmpCanvas;
    } else {
      segmentedCanvas = croppedCanvas;
    }
  }

  // Step 4: Clean ghost alpha & auto-trim empty margins
  onProgress?.('Trimming cutout…');
  const trimmedCanvas = cleanAlphaAndAutoTrim(segmentedCanvas);

  return encodeCanvasToProcessed(
    trimmedCanvas,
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
