import React, { useEffect, useState } from 'react';
import {
  Sparkles,
  Shirt,
  ArrowLeftRight,
  ChevronDown,
  ChevronUp,
  Bookmark,
  Check,
  Loader2,
} from 'lucide-react';
import type { OutfitSuggestion, WardrobeItem } from '../lib/types';

interface OutfitBoardProps {
  suggestion: OutfitSuggestion;
  isSaved?: boolean;
  onSaveOutfit?: (items: {
    top: WardrobeItem;
    bottom: WardrobeItem;
    layer?: WardrobeItem;
    footwear?: WardrobeItem;
  }) => Promise<void> | void;
  onLogOutfitWear?: (items: {
    top: WardrobeItem;
    bottom: WardrobeItem;
    layer?: WardrobeItem;
    footwear?: WardrobeItem;
  }) => Promise<void> | void;
  onActiveFootwearChange?: (footwearId: string | undefined) => void;
}

const SlotTile: React.FC<{ item?: WardrobeItem; label: string }> = ({ item, label }) => {
  if (!item) return null;
  return (
    <div className="flex flex-col items-center gap-1.5 rounded-xl bg-linen/80 p-2">
      <div className="flex aspect-square w-full items-center justify-center overflow-hidden rounded-lg border border-sand/60 bg-cream">
        {item.image_url ? (
          <img
            src={item.image_url}
            alt={item.name}
            className="h-full w-full object-contain p-1.5"
          />
        ) : (
          <Shirt className="h-6 w-6 stroke-[1.5] text-clay/60" />
        )}
      </div>
      <span className="text-[9px] font-semibold uppercase tracking-wider text-clay">{label}</span>
      <span className="line-clamp-1 text-center text-[11px] font-medium text-espresso">
        {item.name}
      </span>
      <span className="inline-flex items-center gap-1 text-[10px] capitalize text-taupe">
        {item.hex_color && (
          <span
            className="inline-block h-2 w-2 shrink-0 rounded-full border border-espresso/15"
            style={{ backgroundColor: item.hex_color }}
          />
        )}
        {item.color.replace(/_/g, ' ')}
      </span>
    </div>
  );
};

const BREAKDOWN_LABELS: { key: keyof NonNullable<OutfitSuggestion['breakdown']>; label: string }[] = [
  { key: 'colorHarmony', label: 'Color & Contrast' },
  { key: 'occasionFormality', label: 'Formality' },
  { key: 'patternBalance', label: 'Pattern' },
  { key: 'classicStructure', label: 'Structure' },
  { key: 'seasonFabric', label: 'Season & Fabric' },
  { key: 'personalizationRotation', label: 'Fit & Freshness' },
];

const DISPLAY_TAGS = new Set([
  'bookend',
  'rule-of-one',
  'rule-of-thirds',
  'monochrome-contrast',
  'neutral-contrast',
  'analogous-harmony',
  'complementary',
  'smart-casual-bridge',
  'fresh-rotation',
  'undertone-match',
  '60-30-10',
]);

export const OutfitBoard: React.FC<OutfitBoardProps> = React.memo(
  ({ suggestion, isSaved = false, onSaveOutfit, onLogOutfitWear, onActiveFootwearChange }) => {
    const [shoeIndex, setShoeIndex] = useState(0);
    const [showBreakdown, setShowBreakdown] = useState(false);
    const [saving, setSaving] = useState(false);
    const [loggingWear, setLoggingWear] = useState(false);
    const [loggedJustNow, setLoggedJustNow] = useState(false);

    const shoeOptions = suggestion.shoeOptions ?? [];
    const fallbackShoes = [
      ...(suggestion.footwear ? [suggestion.footwear] : []),
      ...(suggestion.alternateFootwear ?? []),
    ];
    const totalShoeChoices = shoeOptions.length > 0 ? shoeOptions.length : fallbackShoes.length;
    const activeOption =
      shoeOptions.length > 0 ? shoeOptions[shoeIndex % shoeOptions.length] : undefined;
    const activeShoe =
      activeOption?.footwear ??
      (fallbackShoes.length > 0 ? fallbackShoes[shoeIndex % fallbackShoes.length] : undefined);
    const canSwapShoes = totalShoeChoices > 1;

    // Let the parent know which shoe is actually active so save/wear-state checks
    // (e.g. the bookmark highlight) compare against the swapped shoe, not the default.
    useEffect(() => {
      onActiveFootwearChange?.(activeShoe?.id);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeShoe?.id]);

    // Keep score, breakdown, tags, and reasons strictly in sync with the active swapped shoe
    const displayScore = activeOption?.score ?? suggestion.score;
    const displayBoostPct = activeOption?.undertoneBoostPct ?? suggestion.undertoneBoostPct;
    const displayBreakdown = activeOption?.breakdown ?? suggestion.breakdown;
    const displayReasons = activeOption?.reasons ?? suggestion.reasons;
    const displayTags = (activeOption?.tags ?? suggestion.tags ?? []).filter((t) =>
      DISPLAY_TAGS.has(t)
    );

    const handleSave = async () => {
      if (!onSaveOutfit || saving) return;
      setSaving(true);
      try {
        await onSaveOutfit({
          top: suggestion.top,
          bottom: suggestion.bottom,
          layer: suggestion.layer,
          footwear: activeShoe,
        });
      } finally {
        setSaving(false);
      }
    };

    const handleWearToday = async () => {
      if (!onLogOutfitWear || loggingWear) return;
      setLoggingWear(true);
      try {
        await onLogOutfitWear({
          top: suggestion.top,
          bottom: suggestion.bottom,
          layer: suggestion.layer,
          footwear: activeShoe,
        });
        setLoggedJustNow(true);
        window.setTimeout(() => setLoggedJustNow(false), 1800);
      } finally {
        setLoggingWear(false);
      }
    };

    return (
      <div className="rounded-2xl border border-sand/80 bg-cream p-3.5 shadow-cozy">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Sparkles className="h-4 w-4 text-cognac" />
            <span className="font-display text-sm font-semibold tabular-nums text-espresso">
              Match {displayScore}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {displayBoostPct > 0 && (
              <span className="rounded-full bg-sage-soft px-2 py-0.5 text-[10px] font-semibold text-sage">
                +{displayBoostPct}%
              </span>
            )}
            {displayBreakdown && (
              <button
                type="button"
                onClick={() => setShowBreakdown((v) => !v)}
                className="inline-flex items-center gap-0.5 rounded-full bg-oat/70 px-2 py-0.5 text-[10px] font-medium text-taupe transition hover:bg-sand/70 hover:text-espresso"
              >
                Why
                {showBreakdown ? (
                  <ChevronUp className="h-3 w-3" />
                ) : (
                  <ChevronDown className="h-3 w-3" />
                )}
              </button>
            )}
            {onSaveOutfit && (
              <button
                type="button"
                aria-label={isSaved ? 'Saved outfit' : 'Save outfit'}
                onClick={handleSave}
                disabled={saving}
                className={`inline-flex h-6 w-6 items-center justify-center rounded-full border transition ${
                  isSaved
                    ? 'border-cognac/40 bg-cognac/15 text-cognac'
                    : 'border-sand bg-linen text-taupe hover:border-clay hover:text-espresso'
                }`}
              >
                {saving ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Bookmark className={`h-3 w-3 ${isSaved ? 'fill-current' : ''}`} />
                )}
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <SlotTile item={suggestion.top} label="Top" />
          <SlotTile item={suggestion.bottom} label="Bottom" />
          <SlotTile
            item={activeShoe ?? suggestion.layer}
            label={activeShoe ? 'Shoes' : 'Layer'}
          />
        </div>

        {(canSwapShoes || (suggestion.layer && activeShoe) || onLogOutfitWear) && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {suggestion.layer && activeShoe && (
              <div className="rounded-lg border border-sand/60 bg-linen/70 px-2 py-1 text-[10px] text-taupe">
                Layer: <span className="font-medium text-espresso">{suggestion.layer.name}</span>
              </div>
            )}
            <div className="ml-auto flex items-center gap-1.5">
              {canSwapShoes && (
                <button
                  type="button"
                  onClick={() => setShoeIndex((i) => (i + 1) % totalShoeChoices)}
                  className="inline-flex items-center gap-1 rounded-lg border border-sand/80 bg-linen/80 px-2.5 py-1 text-[10px] font-medium text-espresso transition hover:bg-oat"
                >
                  <ArrowLeftRight className="h-3 w-3 text-cognac" />
                  Swap ({(shoeIndex % totalShoeChoices) + 1}/{totalShoeChoices})
                </button>
              )}
              {onLogOutfitWear && (
                <button
                  type="button"
                  onClick={handleWearToday}
                  disabled={loggingWear}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[10px] font-semibold transition ${
                    loggedJustNow
                      ? 'bg-sage-soft text-sage'
                      : 'bg-espresso text-cream hover:bg-cognac'
                  }`}
                >
                  {loggingWear ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Check className="h-3 w-3" />
                  )}
                  {loggedJustNow ? 'Logged!' : 'Worn Today'}
                </button>
              )}
            </div>
          </div>
        )}

        {showBreakdown && displayBreakdown && (
          <div className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1.5 rounded-xl border border-sand/60 bg-linen/60 p-2.5">
            {BREAKDOWN_LABELS.map(({ key, label }) => {
              const pct = Math.round((displayBreakdown[key] ?? 0) * 100);
              return (
                <div key={key} className="space-y-0.5">
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="text-taupe">{label}</span>
                    <span className="font-semibold tabular-nums text-espresso">{pct}</span>
                  </div>
                  <div className="h-1 w-full overflow-hidden rounded-full bg-sand/70">
                    <div
                      className="h-full rounded-full bg-cognac transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {(displayTags.length > 0 || displayReasons.length > 0) && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {displayTags.slice(0, 4).map((tag) => (
              <span
                key={tag}
                className="rounded-full border border-cognac/20 bg-cognac/10 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-cognac"
              >
                {tag.replace(/-/g, ' ')}
              </span>
            ))}
            {displayReasons.map((reason) => (
              <span
                key={reason}
                className="rounded-full bg-oat/75 px-2.5 py-0.5 text-[10px] font-medium text-taupe"
              >
                {reason}
              </span>
            ))}
          </div>
        )}
      </div>
    );
  }
);

OutfitBoard.displayName = 'OutfitBoard';
