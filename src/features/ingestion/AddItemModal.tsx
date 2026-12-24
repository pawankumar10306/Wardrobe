import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Link as LinkIcon,
  Camera,
  Loader2,
  AlertTriangle,
  Scissors,
  Upload,
  CheckCircle2,
  Sparkles,
  ChevronDown,
} from 'lucide-react';
import { CameraCapture } from '../../components/CameraCapture';
import { tagItemImage, updateItem } from '../../lib/supabase';
import { saveItemWithOfflineQueue } from '../../lib/syncQueue';
import {
  prepareFastPreviewImage,
  processCheckInSelfie,
  processWardrobeItemImage,
  type ProcessedImage,
} from './imageProcessor';
import { importProductFromUrl } from './urlImporter';
import { evaluateSuitability, findDuplicateOwnedItem } from '../advisor/fitRules';
import { getColorSwatch, normalizeColor, normalizeColorToken } from '../../lib/colors';
import type { ItemCategory, ItemStatus, UserProfile, WardrobeItem } from '../../lib/types';

interface AddItemModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (item: WardrobeItem, queued: boolean) => void;
  onUpdated?: (item: WardrobeItem) => void;
  profile: UserProfile;
  existingItems: WardrobeItem[];
  initialUrl?: string | null;
  initialFile?: File | null;
  defaultStatus?: ItemStatus;
  editingItem?: WardrobeItem | null;
}

const OCCASIONS = ['casual', 'smart_casual', 'formal', 'ethnic', 'sporty'];
const SEASONS = ['summer', 'monsoon', 'winter', 'all_season'];
const PATTERNS = ['solid', 'striped', 'checked', 'printed', 'textured'];
const FABRIC_SUGGESTIONS = ['cotton', 'linen', 'denim', 'polyester', 'fleece', 'wool', 'knit', 'silk'];
const COLOR_SUGGESTIONS = [
  'white',
  'cream',
  'beige',
  'light_blue',
  'navy',
  'indigo',
  'olive',
  'charcoal',
  'grey',
  'black',
  'khaki',
  'brown',
  'maroon',
];
const FIT_SUGGESTIONS = [
  'slim_tapered',
  'straight',
  'slim',
  'regular',
  'relaxed',
  'oversized',
  'baggy',
];
const RISE_SUGGESTIONS = ['low_rise', 'mid_rise', 'high_rise'];
const SUB_CATEGORY_SUGGESTIONS: Record<ItemCategory, string[]> = {
  top: ['shirt', 'tshirt', 'polo', 'henley', 'kurta', 'sweater'],
  bottom: ['jeans', 'chinos', 'trousers', 'shorts', 'joggers'],
  footwear: ['sneakers', 'formal_shoes', 'loafers', 'boots', 'sandals'],
  layer: ['jacket', 'overshirt', 'blazer', 'hoodie', 'cardigan'],
};

type StepState = 'idle' | 'working' | 'done' | 'skipped' | 'error';

export const AddItemModal: React.FC<AddItemModalProps> = ({
  open,
  onClose,
  onCreated,
  onUpdated,
  profile,
  existingItems,
  initialUrl,
  initialFile = null,
  defaultStatus = 'owned',
  editingItem = null,
}) => {
  const isEditing = Boolean(editingItem);
  const [mode, setMode] = useState<'camera' | 'url'>('camera');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [fetchingUrl, setFetchingUrl] = useState(false);

  // Independent parallel pipeline states for fast perceived speed
  const [tagState, setTagState] = useState<StepState>('idle');
  const [cutoutState, setCutoutState] = useState<StepState>('idle');
  const [cutoutStage, setCutoutStage] = useState<string>('Cutout');
  const jobIdRef = useRef(0);
  const skipCutoutRef = useRef(false);

  const [processed, setProcessed] = useState<ProcessedImage | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  const [urlInput, setUrlInput] = useState('');
  const [scrapeBlocked, setScrapeBlocked] = useState(false);
  const [scrapeNote, setScrapeNote] = useState<string | null>(null);
  const screenshotInputRef = useRef<HTMLInputElement | null>(null);
  const [duplicateMatch, setDuplicateMatch] = useState<WardrobeItem | null>(null);

  const [name, setName] = useState('');
  const [category, setCategory] = useState<ItemCategory>('top');
  const [subCategory, setSubCategory] = useState('shirt');
  const [color, setColor] = useState('white');
  const [secondaryColors, setSecondaryColors] = useState<string[]>([]);
  const [accentInput, setAccentInput] = useState('');
  const [hexColor, setHexColor] = useState('');
  const [fit, setFit] = useState('');
  const [rise, setRise] = useState('');
  const [inseamIn, setInseamIn] = useState('');
  const [price, setPrice] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [occasion, setOccasion] = useState<string[]>(['casual']);
  const [itemStatus, setItemStatus] = useState<ItemStatus>(defaultStatus);
  const [pattern, setPattern] = useState('');
  const [fabric, setFabric] = useState('');
  const [season, setSeason] = useState<string[]>(['all_season']);
  const [brand, setBrand] = useState('');
  const [size, setSize] = useState('');
  const [purchaseDate, setPurchaseDate] = useState('');
  const [isHemmed, setIsHemmed] = useState(false);
  const [notes, setNotes] = useState('');
  const [showMoreDetails, setShowMoreDetails] = useState(false);

  const setPreviewObjectUrl = (url: string | null) => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
    }
    previewUrlRef.current = url;
    setPreviewUrl(url);
  };

  const resetForm = (nextStatus: ItemStatus = defaultStatus) => {
    jobIdRef.current += 1;
    skipCutoutRef.current = false;
    setPreviewObjectUrl(null);
    setProcessed(null);
    setMode('camera');
    setTagState('idle');
    setCutoutState('idle');
    setCutoutStage('Cutout');
    setFetchingUrl(false);
    setSaving(false);
    setUrlInput('');
    setScrapeBlocked(false);
    setScrapeNote(null);
    setDuplicateMatch(null);
    setName('');
    setCategory('top');
    setSubCategory('shirt');
    setColor('white');
    setSecondaryColors([]);
    setAccentInput('');
    setHexColor('');
    setFit('');
    setRise('');
    setInseamIn('');
    setPrice('');
    setImageUrl('');
    setSourceUrl('');
    setOccasion(['casual']);
    setItemStatus(nextStatus);
    setPattern('');
    setFabric('');
    setSeason(['all_season']);
    setBrand('');
    setSize('');
    setPurchaseDate('');
    setIsHemmed(false);
    setNotes('');
    setShowMoreDetails(false);
    setError(null);
  };

  // Sync form when opening for edit vs create
  useEffect(() => {
    if (!open) return;
    if (editingItem) {
      jobIdRef.current += 1;
      setPreviewObjectUrl(null);
      setProcessed(null);
      setTagState('idle');
      setCutoutState('idle');
      setError(null);
      setDuplicateMatch(null);
      setName(editingItem.name);
      setCategory(editingItem.category);
      setSubCategory(editingItem.sub_category);
      setColor(editingItem.color);
      setSecondaryColors(editingItem.secondary_colors ?? []);
      setAccentInput('');
      setHexColor(editingItem.hex_color ?? '');
      setFit(editingItem.fit ?? '');
      setRise(editingItem.rise ?? '');
      setInseamIn(editingItem.inseam_in != null ? String(editingItem.inseam_in) : '');
      setPrice(editingItem.price != null ? String(editingItem.price) : '');
      setImageUrl(editingItem.image_url ?? '');
      setSourceUrl(editingItem.source_url ?? '');
      setOccasion(editingItem.occasion?.length ? editingItem.occasion : ['casual']);
      setItemStatus(editingItem.status);
      setPattern(editingItem.pattern ?? '');
      setFabric(editingItem.fabric ?? '');
      setSeason(editingItem.season?.length ? editingItem.season : ['all_season']);
      setBrand(editingItem.brand ?? '');
      setSize(editingItem.size ?? '');
      setPurchaseDate(editingItem.purchase_date ?? '');
      setIsHemmed(Boolean(editingItem.is_hemmed));
      setNotes(editingItem.notes ?? '');
      setShowMoreDetails(
        Boolean(
          editingItem.pattern ||
            editingItem.fabric ||
            editingItem.brand ||
            editingItem.size ||
            editingItem.purchase_date ||
            editingItem.is_hemmed ||
            editingItem.notes
        )
      );
    } else {
      resetForm(defaultStatus);
      if (initialFile) {
        setMode('camera');
        if (initialUrl) {
          setUrlInput(initialUrl);
          setSourceUrl(initialUrl);
        }
        void runGarmentPipeline(initialFile, {
          preserveExistingSourceUrl: Boolean(initialUrl),
        });
      } else if (initialUrl) {
        setMode('url');
        setUrlInput(initialUrl);
        void runUrlImport(initialUrl);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editingItem?.id, defaultStatus, initialUrl, initialFile]);

  // Cleanup object URL on unmount
  useEffect(() => {
    return () => {
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    };
  }, []);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, saving, onClose]);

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
        is_hemmed: isHemmed,
        price: price ? Number(price) : null,
      },
      profile
    );
  }, [name, category, subCategory, color, fit, rise, inseamIn, isHemmed, price, profile]);

  const isBusyProcessing = tagState === 'working' || cutoutState === 'working';

  const runUrlImport = async (rawUrl: string) => {
    if (!rawUrl.trim()) return;
    setFetchingUrl(true);
    setError(null);
    setScrapeBlocked(false);
    setScrapeNote(null);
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
      if (scraped.occasion?.length) setOccasion(scraped.occasion);
      setCategory(scraped.category);
      setSubCategory(scraped.sub_category);
      if (!scraped.ok) {
        setScrapeBlocked(true);
        setScrapeNote(
          scraped.note ||
            "Couldn't read this link automatically. Upload a screenshot to auto-tag with AI."
        );
      } else if (scraped.note) {
        setScrapeNote(scraped.note);
      }
    } catch (err) {
      setError((err as Error).message || 'URL import failed.');
      setScrapeBlocked(true);
      setScrapeNote(
        "Couldn't read this link automatically. Upload a screenshot to auto-tag with AI."
      );
    } finally {
      setFetchingUrl(false);
    }
  };

  if (!open) return null;

  const handleClose = () => {
    if (saving) return;
    jobIdRef.current += 1;
    onClose();
  };

  const applyTaggedDraft = (tagged: Awaited<ReturnType<typeof tagItemImage>>) => {
    if (tagged.name) setName(tagged.name);
    if (tagged.category) setCategory(tagged.category);
    if (tagged.sub_category) setSubCategory(tagged.sub_category);
    if (tagged.color) setColor(tagged.color);
    if (Array.isArray(tagged.secondary_colors)) {
      const primary = (tagged.color || color).toLowerCase().trim();
      setSecondaryColors(
        tagged.secondary_colors
          .map(normalizeColorToken)
          .filter((c) => c && c !== primary)
          .slice(0, 3)
      );
    }
    if (tagged.hex_color) setHexColor(tagged.hex_color);
    if (tagged.pattern) setPattern(tagged.pattern);
    if (tagged.fabric) setFabric(tagged.fabric);
    if (tagged.season?.length) setSeason(tagged.season);
    if (tagged.fit) setFit(tagged.fit);
    if (tagged.rise) setRise(tagged.rise);
    if (tagged.inseam_in) setInseamIn(String(tagged.inseam_in));
    if (tagged.price) setPrice(String(tagged.price));
    if (tagged.occasion?.length) setOccasion(tagged.occasion);
  };

  /**
   * Smart garment-only pipeline:
   * 1. Fast resize (~100ms) → show preview immediately
   * 2. Call AI tagger (Gemini 3.5 Flash-Lite, MINIMAL thinking) to get metadata + `garment_box`
   * 3. Crop to `garment_box` (removes UI/head/other garments/duplicate poses) and run
   *    clothes-only segmentation (MediaPipe) with @imgly/background-removal fallback + alpha auto-trim.
   */
  const runGarmentPipeline = async (
    file: File,
    opts?: { preserveExistingSourceUrl?: boolean; allowScreenshotFastRead?: boolean }
  ) => {
    const jobId = ++jobIdRef.current;
    skipCutoutRef.current = false;
    setError(null);
    setDuplicateMatch(null);
    setTagState('working');
    setCutoutState('working');
    setCutoutStage('Waiting for box…');

    let fastImage: ProcessedImage;
    try {
      fastImage = opts?.allowScreenshotFastRead
        ? await processCheckInSelfie(file)
        : await prepareFastPreviewImage(file);
      if (jobId !== jobIdRef.current) return;
      setProcessed(fastImage);
      setPreviewObjectUrl(URL.createObjectURL(fastImage.blob));
    } catch (err) {
      if (jobId !== jobIdRef.current) return;
      setTagState('error');
      setCutoutState('error');
      setError((err as Error).message || 'Could not read image.');
      return;
    }

    let garmentBox: number[] | null = null;
    let detectedCategory: ItemCategory = category;

    try {
      const tagged = await tagItemImage(fastImage.base64, fastImage.mimeType, {
        sourceUrl: opts?.preserveExistingSourceUrl ? sourceUrl || urlInput || undefined : undefined,
      });
      if (jobId !== jobIdRef.current) return;
      applyTaggedDraft(tagged);
      garmentBox = tagged.garment_box ?? null;
      detectedCategory = tagged.category ?? category;
      setScrapeBlocked(false);
      setScrapeNote(null);
      setTagState('done');
    } catch (err) {
      if (jobId !== jobIdRef.current) return;
      setTagState('error');
      setError(
        (err as Error).message || 'Auto-tagging failed — you can still fill fields manually.'
      );
    }

    if (skipCutoutRef.current || jobId !== jobIdRef.current) return;

    try {
      const cutout = await processWardrobeItemImage(file, {
        garmentBox,
        category: detectedCategory,
        onProgress: (stage) => {
          if (jobId === jobIdRef.current && !skipCutoutRef.current) {
            setCutoutStage(stage);
          }
        },
      });
      if (jobId !== jobIdRef.current || skipCutoutRef.current) return;
      setProcessed(cutout);
      setPreviewObjectUrl(URL.createObjectURL(cutout.blob));
      setCutoutState('done');
      setCutoutStage('Cutout ready');
    } catch {
      if (jobId !== jobIdRef.current || skipCutoutRef.current) return;
      setCutoutState('skipped');
      setCutoutStage('Using original');
    }
  };

  const handleCameraCapture = (file: File) => {
    void runGarmentPipeline(file);
  };

  const handleSkipCutout = () => {
    skipCutoutRef.current = true;
    setCutoutState('skipped');
    setCutoutStage('Using original');
  };

  const handleScreenshotFallback = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    void runGarmentPipeline(file, {
      preserveExistingSourceUrl: true,
      allowScreenshotFastRead: true,
    });
  };

  const toggleOccasion = (occ: string) => {
    setOccasion((prev) =>
      prev.includes(occ) ? prev.filter((o) => o !== occ) : [...prev, occ]
    );
  };

  const toggleSeason = (s: string) => {
    setSeason((prev) => {
      if (s === 'all_season') return ['all_season'];
      const withoutAll = prev.filter((item) => item !== 'all_season');
      const next = withoutAll.includes(s)
        ? withoutAll.filter((item) => item !== s)
        : [...withoutAll, s];
      return next.length > 0 ? next : ['all_season'];
    });
  };

  const addAccentColor = (raw: string) => {
    const token = normalizeColorToken(raw);
    const primary = normalizeColorToken(color);
    if (!token || token === primary || secondaryColors.includes(token) || secondaryColors.length >= 3) {
      return;
    }
    setSecondaryColors((prev) => [...prev, token]);
    setAccentInput('');
  };

  const removeAccentColor = (target: string) => {
    setSecondaryColors((prev) => prev.filter((c) => c !== target));
  };

  const persistItem = async () => {
    setSaving(true);
    setError(null);
    setDuplicateMatch(null);

    const primaryClean = normalizeColor(color);
    const payloadBase = {
      name: name.trim(),
      category,
      sub_category: subCategory.trim().toLowerCase() || 'general',
      color: primaryClean,
      secondary_colors: secondaryColors.filter((c) => c !== primaryClean).slice(0, 3),
      hex_color: /^#[0-9a-fA-F]{6}$/.test(hexColor.trim()) ? hexColor.trim().toUpperCase() : null,
      pattern: pattern.trim().toLowerCase() || null,
      fabric: fabric.trim().toLowerCase() || null,
      season: season.length > 0 ? season : ['all_season'],
      fit: fit.trim().toLowerCase() || null,
      rise: category === 'bottom' ? rise.trim().toLowerCase() || null : null,
      inseam_in: category === 'bottom' && inseamIn ? Number(inseamIn) : null,
      is_hemmed: category === 'bottom' ? isHemmed : false,
      brand: brand.trim() || null,
      size: size.trim() || null,
      purchase_date: purchaseDate || null,
      notes: notes.trim() || null,
      occasion: occasion.length > 0 ? occasion : ['casual'],
      price: price ? Number(price) : null,
      status: itemStatus,
    };

    try {
      if (editingItem) {
        const hasNewPhoto = Boolean(processed);
        const { item } = await updateItem(editingItem.id, {
          ...payloadBase,
          ...(hasNewPhoto
            ? { imageBase64: processed?.base64, mimeType: processed?.mimeType }
            : {}),
        });
        onUpdated?.(item);
        onClose();
        return;
      }

      const hasProcessedUpload = Boolean(processed);
      const { item, queued } = await saveItemWithOfflineQueue(
        {
          ...payloadBase,
          imageBase64: hasProcessedUpload ? processed?.base64 : undefined,
          mimeType: hasProcessedUpload ? processed?.mimeType : undefined,
          image_url: !hasProcessedUpload && imageUrl ? imageUrl : undefined,
          source_url: sourceUrl || undefined,
        },
        processed?.blob ?? null
      );
      onCreated(item, queued);
      onClose();
    } catch (err) {
      setError((err as Error).message || 'Failed to save item.');
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Please enter a short item name.');
      return;
    }

    if (!editingItem && itemStatus === 'owned') {
      const dup = findDuplicateOwnedItem({ sub_category: subCategory, color }, existingItems);
      if (dup && !duplicateMatch) {
        setDuplicateMatch(dup);
        return;
      }
    }

    await persistItem();
  };

  const inputClass =
    'w-full rounded-xl border border-sand bg-linen/70 px-3 py-2 text-xs outline-none transition focus:border-cognac focus:bg-cream';

  const statusPillClass = (state: StepState) =>
    state === 'done'
      ? 'bg-sage-soft text-sage'
      : state === 'working'
        ? 'bg-oat text-espresso'
        : state === 'error'
          ? 'bg-rust-soft text-rust'
          : 'bg-linen text-taupe';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-espresso/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-item-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div className="sheet-enter flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-sand bg-cream shadow-cozy-lg sm:rounded-3xl">
        {/* Sticky Header */}
        <div className="flex items-center justify-between border-b border-sand/60 px-5 py-3.5">
          <div>
            <h2
              id="add-item-modal-title"
              className="font-display text-lg font-semibold leading-tight text-espresso"
            >
              {isEditing ? 'Edit Item' : 'Add Wardrobe Item'}
            </h2>
            {!isEditing && (
              <p className="text-[11px] text-taupe">
                Auto-tags, crops &amp; keeps only the garment
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={saving}
            aria-label="Close modal"
            className="flex h-8 w-8 items-center justify-center rounded-full text-clay transition hover:bg-oat hover:text-espresso disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <form id="wardrobe-item-form" onSubmit={handleSave} className="flex-1 overflow-y-auto px-5 py-4">
          {!isEditing && (
            <>
              {/* Mode toggle */}
              <div className="mb-3.5 grid grid-cols-2 gap-1 rounded-xl bg-oat/80 p-1">
                <button
                  type="button"
                  onClick={() => setMode('camera')}
                  className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
                    mode === 'camera' ? 'bg-cream text-espresso shadow-sm' : 'text-taupe'
                  }`}
                >
                  <Camera className="h-3.5 w-3.5" /> Photo / Cutout
                </button>
                <button
                  type="button"
                  onClick={() => setMode('url')}
                  className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
                    mode === 'url' ? 'bg-cream text-espresso shadow-sm' : 'text-taupe'
                  }`}
                >
                  <LinkIcon className="h-3.5 w-3.5" /> Shopping URL
                </button>
              </div>

              {mode === 'camera' ? (
                <div className="mb-3.5 space-y-2.5">
                  <CameraCapture
                    onCapture={handleCameraCapture}
                    facing="environment"
                    cameraLabel={previewUrl ? 'Retake Photo' : 'Take Photo'}
                    galleryLabel="Gallery"
                    hint="Use rear camera for garments, or pick a saved image"
                    disabled={saving}
                  />
                  {previewUrl && (
                    <div className="flex items-center gap-3 rounded-xl border border-sand/70 bg-linen/80 p-2.5">
                      <img
                        src={previewUrl}
                        alt="Item preview"
                        className="h-16 w-16 shrink-0 rounded-lg bg-cream object-contain p-1"
                      />
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${statusPillClass(tagState)}`}
                          >
                            {tagState === 'working' && <Loader2 className="h-2.5 w-2.5 animate-spin" />}
                            {tagState === 'done' && <CheckCircle2 className="h-2.5 w-2.5" />}
                            {tagState === 'working'
                              ? 'AI tagging…'
                              : tagState === 'done'
                                ? 'Tagged'
                                : tagState === 'error'
                                  ? 'Tag failed'
                                  : 'Ready'}
                          </span>
                          {cutoutState !== 'idle' && (
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${statusPillClass(cutoutState)}`}
                            >
                              {cutoutState === 'working' && (
                                <Loader2 className="h-2.5 w-2.5 animate-spin" />
                              )}
                              {cutoutState === 'done' && <CheckCircle2 className="h-2.5 w-2.5" />}
                              {cutoutStage}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[11px] text-taupe">
                          <span className="tabular-nums">
                            {processed?.sizeKB} KB · {processed?.width}×{processed?.height}px
                          </span>
                          {cutoutState === 'working' && (
                            <button
                              type="button"
                              onClick={handleSkipCutout}
                              className="font-semibold text-cognac underline underline-offset-2 hover:text-cognac-dark"
                            >
                              Skip cutout
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="mb-3.5 space-y-2">
                  <div className="flex gap-2">
                    <input
                      type="url"
                      value={urlInput}
                      onChange={(e) => setUrlInput(e.target.value)}
                      placeholder="Paste Myntra / Ajio / Zudio / Amazon link"
                      className={`flex-1 ${inputClass}`}
                    />
                    <button
                      type="button"
                      onClick={() => void runUrlImport(urlInput)}
                      disabled={fetchingUrl || !urlInput.trim()}
                      className="flex shrink-0 items-center gap-1.5 rounded-xl bg-espresso px-3.5 py-2 text-xs font-semibold text-cream transition hover:bg-cognac disabled:opacity-50"
                    >
                      {fetchingUrl ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Fetch'}
                    </button>
                  </div>
                  {scrapeBlocked && (
                    <div className="space-y-2 rounded-xl border border-ochre/30 bg-ochre-soft p-3 text-xs text-ochre">
                      <p>
                        {scrapeNote ||
                          "Couldn't read this link automatically. Upload a screenshot to auto-tag with AI."}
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
                        disabled={tagState === 'working'}
                        onClick={() => screenshotInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-ochre px-3 py-1.5 text-[11px] font-semibold text-cream hover:opacity-90 disabled:opacity-50"
                      >
                        {tagState === 'working' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Upload className="h-3.5 w-3.5" />
                        )}
                        Upload Screenshot
                      </button>
                    </div>
                  )}
                  {(previewUrl || imageUrl) && (
                    <div className="flex items-center gap-3 rounded-xl border border-sand/60 bg-linen/80 p-2">
                      <img
                        src={previewUrl || imageUrl}
                        alt="Product preview"
                        className="h-16 w-16 shrink-0 rounded-lg bg-cream object-contain p-1"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {cutoutState !== 'idle' && (
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${statusPillClass(cutoutState)}`}
                            >
                              {cutoutState === 'working' && (
                                <Loader2 className="h-2.5 w-2.5 animate-spin" />
                              )}
                              {cutoutState === 'done' && <CheckCircle2 className="h-2.5 w-2.5" />}
                              {cutoutStage}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[11px] text-taupe">
                          <span className="line-clamp-1">
                            {previewUrl
                              ? `${processed?.sizeKB} KB · ${processed?.width}×${processed?.height}px`
                              : 'Product image linked'}
                          </span>
                          {cutoutState === 'working' && (
                            <button
                              type="button"
                              onClick={handleSkipCutout}
                              className="shrink-0 font-semibold text-cognac underline underline-offset-2"
                            >
                              Skip cutout
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {isEditing && (
            <div className="mb-3.5 space-y-2 rounded-xl border border-sand/60 bg-linen/80 p-2.5">
              <div className="flex items-center gap-3">
                {(previewUrl || imageUrl) ? (
                  <img
                    src={previewUrl || imageUrl}
                    alt={name || 'Item'}
                    className="h-14 w-14 shrink-0 rounded-lg bg-cream object-contain p-1"
                  />
                ) : (
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-oat text-clay">
                    <Camera className="h-5 w-5" />
                  </div>
                )}
                <div className="min-w-0 flex-1 text-[11px] text-taupe">
                  <p className="font-semibold text-espresso">
                    {previewUrl ? 'New photo ready' : 'Update details or photo'}
                  </p>
                  <p>
                    {cutoutState === 'working'
                      ? cutoutStage
                      : 'Changes save directly to your wardrobe.'}
                  </p>
                </div>
              </div>
              <CameraCapture
                onCapture={handleCameraCapture}
                facing="environment"
                cameraLabel="Replace Photo"
                galleryLabel="Gallery"
                disabled={saving}
              />
            </div>
          )}

          {error && (
            <div className="mb-3 rounded-xl border border-rust/20 bg-rust-soft px-3 py-2 text-xs text-rust">
              {error}
            </div>
          )}

          <div className="space-y-3">
            {/* Status segmented pill */}
            <div>
              <label className="mb-1 block text-[11px] font-medium text-taupe">Save as</label>
              <div className={`grid gap-1 rounded-xl bg-oat/80 p-1 ${isEditing ? 'grid-cols-3' : 'grid-cols-2'}`}>
                {(isEditing ? (['owned', 'wishlist', 'archived'] as const) : (['owned', 'wishlist'] as const)).map((status) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => setItemStatus(status)}
                    className={`rounded-lg py-1.5 text-xs font-semibold capitalize transition ${
                      itemStatus === status
                        ? status === 'wishlist'
                          ? 'bg-ochre text-cream shadow-sm'
                          : status === 'archived'
                            ? 'bg-taupe text-cream shadow-sm'
                            : 'bg-espresso text-cream shadow-sm'
                        : 'text-taupe hover:text-espresso'
                    }`}
                  >
                    {status}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="item-name" className="mb-1 block text-[11px] font-medium text-taupe">
                Name
              </label>
              <input
                id="item-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Olive Slim Linen Shirt"
                className="w-full rounded-xl border border-sand bg-linen/70 px-3 py-2 text-sm outline-none transition focus:border-cognac focus:bg-cream"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor="item-category"
                  className="mb-1 block text-[11px] font-medium text-taupe"
                >
                  Category
                </label>
                <select
                  id="item-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as ItemCategory)}
                  className={inputClass}
                >
                  <option value="top">Top</option>
                  <option value="bottom">Bottom</option>
                  <option value="footwear">Footwear</option>
                  <option value="layer">Layer</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="item-subcategory"
                  className="mb-1 block text-[11px] font-medium text-taupe"
                >
                  Sub-category
                </label>
                <input
                  id="item-subcategory"
                  list="subcategory-options"
                  type="text"
                  value={subCategory}
                  onChange={(e) => setSubCategory(e.target.value)}
                  placeholder="shirt / polo / jeans"
                  className={inputClass}
                />
                <datalist id="subcategory-options">
                  {SUB_CATEGORY_SUGGESTIONS[category].map((opt) => (
                    <option key={opt} value={opt} />
                  ))}
                </datalist>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor="item-color"
                  className="mb-1 block text-[11px] font-medium text-taupe"
                >
                  Primary Color
                </label>
                <div className="flex items-center gap-1.5">
                  <span
                    className="h-6 w-6 shrink-0 rounded-full border border-espresso/15"
                    style={{ backgroundColor: getColorSwatch(color, hexColor) }}
                    title={hexColor || color}
                  />
                  <input
                    id="item-color"
                    list="color-options"
                    type="text"
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    placeholder="olive / navy / white"
                    className={inputClass}
                  />
                  <datalist id="color-options">
                    {COLOR_SUGGESTIONS.map((opt) => (
                      <option key={opt} value={opt} />
                    ))}
                  </datalist>
                </div>
              </div>
              <div>
                <label htmlFor="item-fit" className="mb-1 block text-[11px] font-medium text-taupe">
                  Fit
                </label>
                <input
                  id="item-fit"
                  list="fit-options"
                  type="text"
                  value={fit}
                  onChange={(e) => setFit(e.target.value)}
                  placeholder="slim_tapered / regular"
                  className={inputClass}
                />
                <datalist id="fit-options">
                  {FIT_SUGGESTIONS.map((opt) => (
                    <option key={opt} value={opt} />
                  ))}
                </datalist>
              </div>
            </div>

            {/* Optional Accent Colors (for colourblocked / multi-color items) */}
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label
                  htmlFor="item-accent-color"
                  className="text-[11px] font-medium text-taupe"
                >
                  Accent Colors <span className="text-clay">(multi-color, optional)</span>
                </label>
                <span className="text-[10px] tabular-nums text-clay">
                  {secondaryColors.length}/3
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {secondaryColors.map((accent) => (
                  <span
                    key={accent}
                    className="inline-flex items-center gap-1 rounded-full border border-sand bg-oat/80 px-2.5 py-1 text-[11px] font-medium capitalize text-espresso"
                  >
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full border border-espresso/15"
                      style={{ backgroundColor: getColorSwatch(accent) }}
                    />
                    {accent.replace(/_/g, ' ')}
                    <button
                      type="button"
                      aria-label={`Remove ${accent}`}
                      onClick={() => removeAccentColor(accent)}
                      className="ml-0.5 text-clay hover:text-rust"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
                {secondaryColors.length < 3 && (
                  <div className="flex items-center gap-1">
                    <input
                      id="item-accent-color"
                      list="color-options"
                      type="text"
                      value={accentInput}
                      onChange={(e) => setAccentInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addAccentColor(accentInput);
                        }
                      }}
                      placeholder="+ navy, grey"
                      className="w-28 rounded-full border border-dashed border-sand bg-linen/70 px-2.5 py-1 text-[11px] outline-none transition focus:border-cognac focus:bg-cream"
                    />
                    {accentInput.trim() && (
                      <button
                        type="button"
                        onClick={() => addAccentColor(accentInput)}
                        className="rounded-full bg-espresso px-2.5 py-1 text-[10px] font-semibold text-cream hover:bg-cognac"
                      >
                        Add
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className={`grid gap-2 ${category === 'bottom' ? 'grid-cols-3' : 'grid-cols-1'}`}>
              {category === 'bottom' && (
                <>
                  <div>
                    <label
                      htmlFor="item-rise"
                      className="mb-1 block text-[11px] font-medium text-taupe"
                    >
                      Rise
                    </label>
                    <input
                      id="item-rise"
                      list="rise-options"
                      type="text"
                      value={rise}
                      onChange={(e) => setRise(e.target.value)}
                      placeholder="mid_rise"
                      className={inputClass}
                    />
                    <datalist id="rise-options">
                      {RISE_SUGGESTIONS.map((opt) => (
                        <option key={opt} value={opt} />
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <label
                      htmlFor="item-inseam"
                      className="mb-1 block text-[11px] font-medium text-taupe"
                    >
                      Inseam (in)
                    </label>
                    <input
                      id="item-inseam"
                      type="number"
                      step="0.5"
                      value={inseamIn}
                      onChange={(e) => setInseamIn(e.target.value)}
                      placeholder="30"
                      className={inputClass}
                    />
                  </div>
                </>
              )}
              <div>
                <label
                  htmlFor="item-price"
                  className="mb-1 block text-[11px] font-medium text-taupe"
                >
                  Price (₹) <span className="text-clay">(optional)</span>
                </label>
                <input
                  id="item-price"
                  type="number"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder="1299"
                  className={inputClass}
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-taupe">Occasions</label>
              <div className="flex flex-wrap gap-1.5">
                {OCCASIONS.map((occ) => (
                  <button
                    key={occ}
                    type="button"
                    onClick={() => toggleOccasion(occ)}
                    className={`rounded-full px-3 py-1.5 text-[11px] font-medium capitalize transition ${
                      occasion.includes(occ)
                        ? 'bg-espresso text-cream shadow-sm'
                        : 'bg-oat text-taupe hover:text-espresso'
                    }`}
                  >
                    {occ.replace('_', ' ')}
                  </button>
                ))}
              </div>
            </div>

            {/* Collapsible More Details */}
            <div className="rounded-xl border border-sand/70 bg-linen/50">
              <button
                type="button"
                onClick={() => setShowMoreDetails((prev) => !prev)}
                className="flex w-full items-center justify-between px-3 py-2.5 text-left text-[11px] font-semibold text-espresso"
              >
                <span>
                  More details{' '}
                  <span className="font-normal text-clay">
                    (pattern, fabric, brand, size, notes)
                  </span>
                </span>
                <ChevronDown
                  className={`h-4 w-4 text-clay transition ${showMoreDetails ? 'rotate-180' : ''}`}
                />
              </button>

              {showMoreDetails && (
                <div className="space-y-3 border-t border-sand/60 px-3 pb-3 pt-2.5">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label htmlFor="item-pattern" className="mb-1 block text-[11px] font-medium text-taupe">
                        Pattern
                      </label>
                      <select
                        id="item-pattern"
                        value={pattern}
                        onChange={(e) => setPattern(e.target.value)}
                        className={inputClass}
                      >
                        <option value="">Unspecified</option>
                        {PATTERNS.map((p) => (
                          <option key={p} value={p}>
                            {p.charAt(0).toUpperCase() + p.slice(1)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="item-fabric" className="mb-1 block text-[11px] font-medium text-taupe">
                        Fabric
                      </label>
                      <input
                        id="item-fabric"
                        list="fabric-options"
                        type="text"
                        value={fabric}
                        onChange={(e) => setFabric(e.target.value)}
                        placeholder="cotton / linen / denim"
                        className={inputClass}
                      />
                      <datalist id="fabric-options">
                        {FABRIC_SUGGESTIONS.map((opt) => (
                          <option key={opt} value={opt} />
                        ))}
                      </datalist>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-taupe">Season</label>
                    <div className="flex flex-wrap gap-1.5">
                      {SEASONS.map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => toggleSeason(s)}
                          className={`rounded-full px-2.5 py-1 text-[11px] font-medium capitalize transition ${
                            season.includes(s)
                              ? 'bg-espresso text-cream shadow-sm'
                              : 'bg-oat text-taupe hover:text-espresso'
                          }`}
                        >
                          {s.replace('_', ' ')}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label htmlFor="item-brand" className="mb-1 block text-[11px] font-medium text-taupe">
                        Brand
                      </label>
                      <input
                        id="item-brand"
                        type="text"
                        value={brand}
                        onChange={(e) => setBrand(e.target.value)}
                        placeholder="Snitch"
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label htmlFor="item-size" className="mb-1 block text-[11px] font-medium text-taupe">
                        Size
                      </label>
                      <input
                        id="item-size"
                        type="text"
                        value={size}
                        onChange={(e) => setSize(e.target.value)}
                        placeholder="M / 30"
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label htmlFor="item-purchase-date" className="mb-1 block text-[11px] font-medium text-taupe">
                        Bought
                      </label>
                      <input
                        id="item-purchase-date"
                        type="date"
                        value={purchaseDate}
                        onChange={(e) => setPurchaseDate(e.target.value)}
                        className={inputClass}
                      />
                    </div>
                  </div>

                  {category === 'bottom' && (
                    <label className="flex cursor-pointer items-center gap-2 rounded-lg bg-cream/80 px-2.5 py-2 text-[11px] font-medium text-espresso">
                      <input
                        type="checkbox"
                        checked={isHemmed}
                        onChange={(e) => setIsHemmed(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-sand accent-cognac"
                      />
                      Already hemmed / tailored (hides hem badge)
                    </label>
                  )}

                  <div>
                    <label htmlFor="item-notes" className="mb-1 block text-[11px] font-medium text-taupe">
                      Notes
                    </label>
                    <textarea
                      id="item-notes"
                      rows={2}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Shrinks in wash, tight shoulders, tailor done…"
                      className={inputClass}
                    />
                  </div>
                </div>
              )}
            </div>

            {(liveEval.flags.length > 0 || liveEval.hemBadge) && (
              <div className="space-y-1.5 rounded-xl bg-ochre-soft p-2.5 text-[11px] text-ochre">
                {liveEval.hemBadge && (
                  <div className="flex items-center gap-1.5 font-medium">
                    <Scissors className="h-3.5 w-3.5 shrink-0" />
                    <span>{liveEval.hemBadge}</span>
                  </div>
                )}
                {liveEval.flags.map((flag) => (
                  <div key={flag} className="flex items-center gap-1.5 text-rust">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>{flag}</span>
                  </div>
                ))}
              </div>
            )}

            {duplicateMatch && (
              <div className="space-y-2 rounded-xl border border-ochre/30 bg-ochre-soft p-3 text-xs text-espresso">
                <p className="font-medium">
                  You already own <span className="font-semibold">{duplicateMatch.name}</span> (
                  {duplicateMatch.color.replace(/_/g, ' ')}{' '}
                  {duplicateMatch.sub_category.replace(/_/g, ' ')}). Save anyway?
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void persistItem()}
                    className="rounded-lg bg-espresso px-3 py-1.5 text-[11px] font-semibold text-cream disabled:opacity-50"
                  >
                    Save Anyway
                  </button>
                  <button
                    type="button"
                    onClick={() => setDuplicateMatch(null)}
                    className="rounded-lg border border-sand bg-cream px-3 py-1.5 text-[11px] font-semibold text-taupe"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        </form>

        {/* Sticky Footer */}
        <div className="safe-bottom border-t border-sand/60 bg-cream px-5 py-3">
          <button
            type="submit"
            form="wardrobe-item-form"
            disabled={saving || (tagState === 'working' && !name.trim())}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-cognac py-2.5 text-sm font-semibold text-cream shadow-sm transition hover:bg-cognac-dark active:scale-[0.99] disabled:opacity-50"
          >
            {saving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                {isEditing ? 'Saving changes…' : 'Saving item…'}
              </>
            ) : isBusyProcessing && cutoutState === 'working' ? (
              <>
                <Sparkles className="h-4 w-4" />
                {isEditing ? 'Save Changes' : 'Save with current photo'}
              </>
            ) : isEditing ? (
              'Save Changes'
            ) : itemStatus === 'wishlist' ? (
              'Add to Wishlist'
            ) : (
              'Save to Wardrobe'
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
