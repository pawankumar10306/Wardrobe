import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, Link as LinkIcon, Camera, Loader2, AlertTriangle, Scissors, Upload } from 'lucide-react';
import { CameraCapture } from '../../components/CameraCapture';
import { tagItemImage } from '../../lib/supabase';
import { getCachedItems, saveItemWithOfflineQueue } from '../../lib/syncQueue';
import {
  processCheckInSelfie,
  processWardrobeItemImage,
  type ProcessedImage,
} from './imageProcessor';
import { importProductFromUrl } from './urlImporter';
import { evaluateSuitability, findDuplicateOwnedItem } from '../advisor/fitRules';
import type { ItemCategory, ItemStatus, UserProfile, WardrobeItem } from '../../lib/types';

interface AddItemModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (item: WardrobeItem, queued: boolean) => void;
  profile: UserProfile;
  initialUrl?: string | null;
}

const OCCASIONS = ['casual', 'smart_casual', 'formal', 'ethnic', 'sporty'];

export const AddItemModal: React.FC<AddItemModalProps> = ({
  open,
  onClose,
  onCreated,
  profile,
  initialUrl,
}) => {
  const [mode, setMode] = useState<'camera' | 'url'>('camera');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Image state (camera mode or screenshot fallback)
  const [processed, setProcessed] = useState<ProcessedImage | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  // URL mode & blocked screenshot fallback
  const [urlInput, setUrlInput] = useState('');
  const [scrapeBlocked, setScrapeBlocked] = useState(false);
  const screenshotInputRef = useRef<HTMLInputElement | null>(null);

  // Duplicate guard state
  const [duplicateMatch, setDuplicateMatch] = useState<WardrobeItem | null>(null);

  // Form fields
  const [name, setName] = useState('');
  const [category, setCategory] = useState<ItemCategory>('top');
  const [subCategory, setSubCategory] = useState('shirt');
  const [color, setColor] = useState('white');
  const [hexColor, setHexColor] = useState('');
  const [fit, setFit] = useState('');
  const [rise, setRise] = useState('');
  const [inseamIn, setInseamIn] = useState('');
  const [price, setPrice] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [occasion, setOccasion] = useState<string[]>(['casual']);
  const [itemStatus, setItemStatus] = useState<ItemStatus>('owned');

  const liveEval = useMemo(() => {
    return evaluateSuitability(
      {
        name,
        category,
        sub_category: subCategory,
        color,
        fit: fit || null,
        rise: rise || null,
        inseam_in: inseamIn ? Number(inseamIn) : null,
        price: price ? Number(price) : null,
      },
      profile
    );
  }, [name, category, subCategory, color, fit, rise, inseamIn, price, profile]);

  const runUrlImport = async (rawUrl: string) => {
    if (!rawUrl.trim()) return;
    setBusy(true);
    setError(null);
    setScrapeBlocked(false);
    setStatusMsg('Fetching lean product details…');
    try {
      const scraped = await importProductFromUrl(rawUrl);
      setSourceUrl(scraped.source_url);
      if (scraped.name) setName(scraped.name);
      if (scraped.image_url) setImageUrl(scraped.image_url);
      if (scraped.color) setColor(scraped.color);
      if (scraped.hex_color) setHexColor(scraped.hex_color);
      if (scraped.fit) setFit(scraped.fit);
      if (scraped.rise) setRise(scraped.rise);
      if (scraped.inseam_in) setInseamIn(String(scraped.inseam_in));
      if (scraped.price) setPrice(String(scraped.price));
      setCategory(scraped.category);
      setSubCategory(scraped.sub_category);
      if (!scraped.ok) {
        setScrapeBlocked(true);
        setStatusMsg(null);
      } else {
        setStatusMsg(scraped.note || `Imported from ${scraped.merchant}`);
      }
    } catch (err) {
      setError((err as Error).message || 'URL import failed.');
      setScrapeBlocked(true);
      setStatusMsg(null);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (open && initialUrl) {
      setMode('url');
      setUrlInput(initialUrl);
      void runUrlImport(initialUrl);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialUrl]);

  if (!open) return null;

  const resetForm = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setProcessed(null);
    setPreviewUrl(null);
    setUrlInput('');
    setScrapeBlocked(false);
    setDuplicateMatch(null);
    setName('');
    setCategory('top');
    setSubCategory('shirt');
    setColor('white');
    setHexColor('');
    setFit('');
    setRise('');
    setInseamIn('');
    setPrice('');
    setImageUrl('');
    setSourceUrl('');
    setOccasion(['casual']);
    setItemStatus('owned');
    setError(null);
    setStatusMsg(null);
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const applyTaggedDraft = (tagged: Awaited<ReturnType<typeof tagItemImage>>) => {
    if (tagged.name) setName(tagged.name);
    if (tagged.category) setCategory(tagged.category);
    if (tagged.sub_category) setSubCategory(tagged.sub_category);
    if (tagged.color) setColor(tagged.color);
    if (tagged.hex_color) setHexColor(tagged.hex_color);
    if (tagged.fit) setFit(tagged.fit);
    if (tagged.rise) setRise(tagged.rise);
    if (tagged.inseam_in) setInseamIn(String(tagged.inseam_in));
    if (tagged.price) setPrice(String(tagged.price));
    if (tagged.occasion?.length) setOccasion(tagged.occasion);
  };

  const handleCameraCapture = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      const result = await processWardrobeItemImage(file, (stage) => setStatusMsg(stage));
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setProcessed(result);
      setPreviewUrl(URL.createObjectURL(result.blob));

      setStatusMsg('Auto-tagging with Gemini 2.5 Flash…');
      const tagged = await tagItemImage(result.base64, result.mimeType);
      applyTaggedDraft(tagged);
      setStatusMsg(`Ready (${result.sizeKB} KB · ${result.width}×${result.height}px)`);
    } catch (err) {
      setError((err as Error).message || 'Could not process image.');
      setStatusMsg(null);
    } finally {
      setBusy(false);
    }
  };

  const handleScreenshotFallback = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setBusy(true);
    setError(null);
    setStatusMsg('Compressing screenshot (1024px, quality 0.75)…');
    try {
      // Reuse existing 1024px JPEG/WebP 0.75 compressor (no background removal)
      const compressed = await processCheckInSelfie(file);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setProcessed(compressed);
      setPreviewUrl(URL.createObjectURL(compressed.blob));

      setStatusMsg('Tagging screenshot with Gemini 2.5 Flash…');
      const tagged = await tagItemImage(compressed.base64, compressed.mimeType, {
        sourceUrl: sourceUrl || urlInput || undefined,
      });
      applyTaggedDraft(tagged);
      setScrapeBlocked(false);
      setStatusMsg(`Auto-tagged from screenshot (${compressed.sizeKB} KB)`);
    } catch (err) {
      setError((err as Error).message || 'Screenshot tagging failed.');
      setStatusMsg(null);
    } finally {
      setBusy(false);
    }
  };

  const handleScrapeUrl = () => {
    void runUrlImport(urlInput);
  };

  const toggleOccasion = (occ: string) => {
    setOccasion((prev) =>
      prev.includes(occ) ? prev.filter((o) => o !== occ) : [...prev, occ]
    );
  };

  const persistItem = async () => {
    setBusy(true);
    setError(null);
    setDuplicateMatch(null);
    setStatusMsg('Saving item…');
    try {
      const hasProcessedUpload = Boolean(processed);
      const { item, queued } = await saveItemWithOfflineQueue(
        {
          name: name.trim(),
          category,
          sub_category: subCategory.trim() || 'general',
          color: color.trim().toLowerCase() || 'neutral',
          hex_color: /^#[0-9a-fA-F]{6}$/.test(hexColor.trim()) ? hexColor.trim().toUpperCase() : null,
          fit: fit.trim().toLowerCase() || null,
          rise: rise.trim().toLowerCase() || null,
          inseam_in: inseamIn ? Number(inseamIn) : null,
          occasion: occasion.length > 0 ? occasion : ['casual'],
          imageBase64: hasProcessedUpload ? processed?.base64 : undefined,
          mimeType: hasProcessedUpload ? processed?.mimeType : undefined,
          image_url: !hasProcessedUpload && imageUrl ? imageUrl : undefined,
          source_url: sourceUrl || undefined,
          price: price ? Number(price) : null,
          status: itemStatus,
        },
        processed?.blob ?? null
      );
      onCreated(item, queued);
      handleClose();
    } catch (err) {
      setError((err as Error).message || 'Failed to save item.');
      setStatusMsg(null);
    } finally {
      setBusy(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Please enter a short item name.');
      return;
    }

    // Deterministic duplicate check against cached owned items before saving
    const cached = await getCachedItems();
    const dup = findDuplicateOwnedItem({ sub_category: subCategory, color }, cached);
    if (dup && !duplicateMatch) {
      setDuplicateMatch(dup);
      return;
    }

    await persistItem();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4">
      <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 shadow-xl sm:rounded-3xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-900">Add Wardrobe Item</h2>
          <button
            type="button"
            onClick={handleClose}
            className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode toggle */}
        <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setMode('camera')}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
              mode === 'camera' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
            }`}
          >
            <Camera className="h-3.5 w-3.5" /> Camera Cutout
          </button>
          <button
            type="button"
            onClick={() => setMode('url')}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
              mode === 'url' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
            }`}
          >
            <LinkIcon className="h-3.5 w-3.5" /> Shopping URL
          </button>
        </div>

        {mode === 'camera' ? (
          <div className="mb-4 space-y-3">
            <CameraCapture
              onCapture={handleCameraCapture}
              facing="environment"
              label="Capture Item"
              disabled={busy}
            />
            {previewUrl && (
              <div className="flex items-center gap-3 rounded-xl bg-slate-50 p-2.5">
                <img
                  src={previewUrl}
                  alt="Cutout preview"
                  className="h-16 w-16 rounded-lg bg-white object-contain p-1"
                />
                <div className="text-xs text-slate-600">
                  <p className="font-semibold text-slate-800">WebP Cutout Ready</p>
                  <p>
                    {processed?.sizeKB} KB · {processed?.width}×{processed?.height}px
                  </p>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="mb-4 space-y-2">
            <div className="flex gap-2">
              <input
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="Paste Myntra / Ajio / Zudio / Amazon link"
                className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs outline-none focus:border-teal-600"
              />
              <button
                type="button"
                onClick={handleScrapeUrl}
                disabled={busy || !urlInput.trim()}
                className="shrink-0 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
              >
                Fetch
              </button>
            </div>
            {scrapeBlocked && (
              <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <p>
                  Couldn&apos;t read this link automatically. Upload a screenshot of the product
                  page to auto-tag it.
                </p>
                <input
                  ref={screenshotInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleScreenshotFallback}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => screenshotInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
                >
                  <Upload className="h-3.5 w-3.5" /> Upload Screenshot
                </button>
              </div>
            )}
            {(previewUrl || imageUrl) && (
              <div className="flex items-center gap-3 rounded-xl bg-slate-50 p-2">
                <img
                  src={previewUrl || imageUrl}
                  alt="Product preview"
                  className="h-14 w-14 rounded-lg bg-white object-contain"
                />
                <p className="line-clamp-2 text-[11px] text-slate-500">
                  {previewUrl ? `Screenshot ready (${processed?.sizeKB} KB)` : 'Product image linked'}
                </p>
              </div>
            )}
          </div>
        )}

        {statusMsg && (
          <div className="mb-3 flex items-center gap-2 rounded-xl bg-teal-50 px-3 py-2 text-xs text-teal-800">
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />}
            <span>{statusMsg}</span>
          </div>
        )}
        {error && (
          <div className="mb-3 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</div>
        )}

        <form onSubmit={handleSave} className="space-y-3">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">Name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Olive Slim Linen Shirt"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-teal-600"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-500">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as ItemCategory)}
                className="w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs outline-none focus:border-teal-600"
              >
                <option value="top">Top</option>
                <option value="bottom">Bottom</option>
                <option value="footwear">Footwear</option>
                <option value="layer">Layer</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-500">Sub-category</label>
              <input
                type="text"
                value={subCategory}
                onChange={(e) => setSubCategory(e.target.value)}
                placeholder="shirt / jeans / chinos"
                className="w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs outline-none focus:border-teal-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-500">Color</label>
              <div className="flex items-center gap-1.5">
                {/^#[0-9a-fA-F]{6}$/.test(hexColor) && (
                  <span
                    className="h-6 w-6 shrink-0 rounded-full border border-black/15"
                    style={{ backgroundColor: hexColor }}
                  />
                )}
                <input
                  type="text"
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                  placeholder="olive / navy / white"
                  className="w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs outline-none focus:border-teal-600"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-500">Fit</label>
              <input
                type="text"
                value={fit}
                onChange={(e) => setFit(e.target.value)}
                placeholder="slim_tapered / straight"
                className="w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs outline-none focus:border-teal-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-500">Rise</label>
              <input
                type="text"
                value={rise}
                onChange={(e) => setRise(e.target.value)}
                placeholder="mid_rise"
                className="w-full rounded-xl border border-slate-300 px-2 py-2 text-xs outline-none focus:border-teal-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-500">Inseam (in)</label>
              <input
                type="number"
                step="0.5"
                value={inseamIn}
                onChange={(e) => setInseamIn(e.target.value)}
                placeholder="30"
                className="w-full rounded-xl border border-slate-300 px-2 py-2 text-xs outline-none focus:border-teal-600"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-500">Price (₹)</label>
              <input
                type="number"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="1299"
                className="w-full rounded-xl border border-slate-300 px-2 py-2 text-xs outline-none focus:border-teal-600"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">Occasions</label>
            <div className="flex flex-wrap gap-1.5">
              {OCCASIONS.map((occ) => (
                <button
                  key={occ}
                  type="button"
                  onClick={() => toggleOccasion(occ)}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-medium capitalize ${
                    occasion.includes(occ)
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {occ.replace('_', ' ')}
                </button>
              ))}
            </div>
          </div>

          {/* Live fit rule feedback */}
          {(liveEval.flags.length > 0 || liveEval.hemBadge) && (
            <div className="space-y-1.5 rounded-xl bg-amber-50 p-2.5 text-[11px] text-amber-900">
              {liveEval.hemBadge && (
                <div className="flex items-center gap-1.5 font-medium">
                  <Scissors className="h-3.5 w-3.5 shrink-0" />
                  <span>{liveEval.hemBadge}</span>
                </div>
              )}
              {liveEval.flags.map((flag) => (
                <div key={flag} className="flex items-center gap-1.5 text-rose-700">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>{flag}</span>
                </div>
              ))}
            </div>
          )}

          {/* Duplicate guard warning */}
          {duplicateMatch && (
            <div className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
              <p className="font-medium">
                You already own <span className="font-semibold">{duplicateMatch.name}</span> (
                {duplicateMatch.color.replace(/_/g, ' ')}{' '}
                {duplicateMatch.sub_category.replace(/_/g, ' ')}). Save anyway?
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void persistItem()}
                  className="rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white"
                >
                  Save Anyway
                </button>
                <button
                  type="button"
                  onClick={() => setDuplicateMatch(null)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          <div className="flex items-center gap-2 pt-1">
            <select
              value={itemStatus}
              onChange={(e) => setItemStatus(e.target.value as ItemStatus)}
              className="rounded-xl border border-slate-300 px-2.5 py-2.5 text-xs font-medium"
            >
              <option value="owned">Owned</option>
              <option value="wishlist">Wishlist</option>
            </select>
            <button
              type="submit"
              disabled={busy}
              className="flex-1 rounded-xl bg-teal-700 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-800 disabled:opacity-50"
            >
              {busy ? 'Working…' : 'Save Item'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
