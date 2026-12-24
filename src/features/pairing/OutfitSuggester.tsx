import React, { useMemo, useState } from 'react';
import {
  RefreshCw,
  Info,
  Bookmark,
  Heart,
  Trash2,
  Check,
  Pencil,
  Shirt,
  Loader2,
  X,
} from 'lucide-react';
import { generateOutfitSuggestions } from './colorMatrix';
import { getUndertoneBoostInfo } from '../undertone/rollingScore';
import { OutfitBoard } from '../../components/OutfitBoard';
import type { SavedOutfit, UserProfile, WardrobeItem } from '../../lib/types';

interface OutfitSuggesterProps {
  items: WardrobeItem[];
  profile: UserProfile;
  savedOutfits: SavedOutfit[];
  onSaveOutfit: (payload: {
    top: WardrobeItem;
    bottom: WardrobeItem;
    layer?: WardrobeItem;
    footwear?: WardrobeItem;
    occasion?: string;
  }) => Promise<void>;
  onUpdateSavedOutfit: (
    id: string,
    patch: Partial<Pick<SavedOutfit, 'name' | 'favorite'>>
  ) => Promise<void>;
  onDeleteSavedOutfit: (id: string) => Promise<void>;
  onLogOutfitWear: (payload: {
    top?: WardrobeItem;
    bottom?: WardrobeItem;
    layer?: WardrobeItem;
    footwear?: WardrobeItem;
    savedOutfitId?: string;
  }) => Promise<void>;
}

const OCCASION_FILTERS = ['all', 'casual', 'smart_casual', 'formal', 'ethnic'];
const SEASON_FILTERS = [
  { id: 'all_season', label: 'All Season' },
  { id: 'summer', label: 'Summer' },
  { id: 'monsoon', label: 'Monsoon' },
  { id: 'winter', label: 'Winter' },
];

const MiniSlot: React.FC<{ item?: WardrobeItem; label: string }> = ({ item, label }) => (
  <div className="flex flex-col items-center gap-1 rounded-xl bg-linen/80 p-1.5">
    <div className="flex aspect-square w-full items-center justify-center overflow-hidden rounded-lg border border-sand/60 bg-cream">
      {item?.image_url ? (
        <img src={item.image_url} alt={item.name} className="h-full w-full object-contain p-1" />
      ) : (
        <Shirt className="h-5 w-5 stroke-[1.5] text-clay/60" />
      )}
    </div>
    <span className="text-[8px] font-semibold uppercase tracking-wider text-clay">{label}</span>
    <span className="line-clamp-1 text-center text-[10px] font-medium text-espresso">
      {item ? item.name : 'Removed'}
    </span>
  </div>
);

export const OutfitSuggester: React.FC<OutfitSuggesterProps> = ({
  items,
  profile,
  savedOutfits,
  onSaveOutfit,
  onUpdateSavedOutfit,
  onDeleteSavedOutfit,
  onLogOutfitWear,
}) => {
  const [view, setView] = useState<'suggested' | 'saved'>('suggested');
  const [occasion, setOccasion] = useState('all');
  const [activeSeason, setActiveSeason] = useState<string>('all_season');
  const [offset, setOffset] = useState(0);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [busySavedId, setBusySavedId] = useState<string | null>(null);
  const [activeFootwearIds, setActiveFootwearIds] = useState<Record<string, string | undefined>>({});

  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  const boostInfo = useMemo(
    () => getUndertoneBoostInfo(profile.undertone_scores),
    [profile.undertone_scores]
  );

  const suggestions = useMemo(
    () =>
      generateOutfitSuggestions(items, profile.undertone_scores, occasion, 20, {
        colorAffinity: profile.color_affinity,
        activeSeason: activeSeason === 'all_season' ? null : activeSeason,
      }),
    [items, profile.undertone_scores, profile.color_affinity, occasion, activeSeason]
  );

  const visible = useMemo(() => {
    if (suggestions.length <= 5) return suggestions;
    const start = offset % suggestions.length;
    const slice = suggestions.slice(start, start + 5);
    return slice.length < 5 ? [...slice, ...suggestions.slice(0, 5 - slice.length)] : slice;
  }, [suggestions, offset]);

  const isComboSaved = (topId: string, bottomId: string, footwearId?: string) =>
    savedOutfits.some(
      (o) =>
        o.top_id === topId &&
        o.bottom_id === bottomId &&
        (o.footwear_id ?? null) === (footwearId ?? null)
    );

  const sortedSaved = useMemo(
    () =>
      [...savedOutfits].sort((a, b) => {
        if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      }),
    [savedOutfits]
  );

  const handleRenameSubmit = async (id: string) => {
    setBusySavedId(id);
    try {
      await onUpdateSavedOutfit(id, { name: editName.trim() || null });
      setEditingId(null);
    } finally {
      setBusySavedId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 rounded-2xl border border-sand/80 bg-cream p-3.5 shadow-cozy">
        <div className="text-xs">
          <p className="font-display text-sm font-semibold text-espresso">
            Owned-Only Pairing Engine
          </p>
          <p className="mt-0.5 text-taupe">{boostInfo.statusLabel}</p>
        </div>
        {view === 'suggested' && suggestions.length > 5 && (
          <button
            type="button"
            onClick={() => setOffset((n) => n + 5)}
            className="flex shrink-0 items-center gap-1.5 rounded-xl bg-oat px-3 py-1.5 text-xs font-semibold text-espresso transition hover:bg-sand/70"
          >
            <RefreshCw className="h-3.5 w-3.5 text-cognac" /> Next Set
          </button>
        )}
      </div>

      {/* Suggested / Saved segmented toggle */}
      <div className="grid grid-cols-2 gap-1 rounded-xl border border-sand bg-oat/60 p-1">
        <button
          type="button"
          onClick={() => setView('suggested')}
          className={`rounded-lg py-1.5 text-xs font-semibold transition ${
            view === 'suggested'
              ? 'bg-cream text-espresso shadow-sm'
              : 'text-taupe hover:text-espresso'
          }`}
        >
          Suggested ({suggestions.length})
        </button>
        <button
          type="button"
          onClick={() => setView('saved')}
          className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition ${
            view === 'saved'
              ? 'bg-cream text-espresso shadow-sm'
              : 'text-taupe hover:text-espresso'
          }`}
        >
          <Bookmark className="h-3 w-3" />
          Saved ({savedOutfits.length})
        </button>
      </div>

      {view === 'suggested' && (
        <>
          <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
            {OCCASION_FILTERS.map((occ) => (
              <button
                key={occ}
                type="button"
                onClick={() => {
                  setOccasion(occ);
                  setOffset(0);
                }}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium capitalize transition ${
                  occasion === occ
                    ? 'bg-espresso text-cream shadow-sm'
                    : 'border border-sand bg-cream text-taupe hover:border-clay hover:text-espresso'
                }`}
              >
                {occ.replace('_', ' ')}
              </button>
            ))}
          </div>

          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1">
            {SEASON_FILTERS.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setActiveSeason(s.id);
                  setOffset(0);
                }}
                className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-medium transition ${
                  activeSeason === s.id
                    ? 'bg-cognac/15 text-cognac border border-cognac/30'
                    : 'border border-sand/70 bg-linen text-taupe hover:text-espresso'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          {visible.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-3xl border border-dashed border-sand bg-cream/80 p-8 text-center text-sm text-taupe">
              <Info className="h-6 w-6 text-clay" />
              <p className="font-display font-semibold text-espresso">
                Not enough owned items to pair yet
              </p>
              <p className="text-xs">
                Add at least one owned top and one owned bottom to generate suggestions.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {visible.map((s) => (
                <OutfitBoard
                  key={s.id}
                  suggestion={s}
                  isSaved={isComboSaved(
                    s.top.id,
                    s.bottom.id,
                    activeFootwearIds[s.id] ?? s.footwear?.id
                  )}
                  onSaveOutfit={(parts) =>
                    onSaveOutfit({
                      ...parts,
                      occasion: occasion === 'all' ? undefined : occasion,
                    })
                  }
                  onLogOutfitWear={(parts) => onLogOutfitWear(parts)}
                  onActiveFootwearChange={(footwearId) =>
                    setActiveFootwearIds((prev) =>
                      prev[s.id] === footwearId ? prev : { ...prev, [s.id]: footwearId }
                    )
                  }
                />
              ))}
            </div>
          )}
        </>
      )}

      {view === 'saved' && (
        <>
          {sortedSaved.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-3xl border border-dashed border-sand bg-cream/80 p-8 text-center text-sm text-taupe">
              <Bookmark className="h-6 w-6 text-clay" />
              <p className="font-display font-semibold text-espresso">No saved outfits yet</p>
              <p className="text-xs">
                Tap the bookmark icon on any suggested outfit to save it here.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {sortedSaved.map((saved) => {
                const top = saved.top_id ? itemById.get(saved.top_id) : undefined;
                const bottom = saved.bottom_id ? itemById.get(saved.bottom_id) : undefined;
                const layer = saved.layer_id ? itemById.get(saved.layer_id) : undefined;
                const footwear = saved.footwear_id ? itemById.get(saved.footwear_id) : undefined;
                const busy = busySavedId === saved.id;
                const isEditing = editingId === saved.id;
                const fallbackTitle = [top?.name, bottom?.name].filter(Boolean).join(' + ') || 'Saved Outfit';

                return (
                  <div
                    key={saved.id}
                    className="rounded-2xl border border-sand/80 bg-cream p-3.5 shadow-cozy"
                  >
                    <div className="mb-2.5 flex items-center justify-between gap-2">
                      {isEditing ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void handleRenameSubmit(saved.id);
                          }}
                          className="flex flex-1 items-center gap-1.5"
                        >
                          <input
                            type="text"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            placeholder="Outfit name"
                            autoFocus
                            className="flex-1 rounded-lg border border-sand bg-linen px-2 py-1 text-xs outline-none focus:border-cognac"
                          />
                          <button
                            type="submit"
                            disabled={busy}
                            className="rounded-lg bg-espresso px-2 py-1 text-[10px] font-semibold text-cream"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="rounded-lg bg-oat p-1 text-taupe"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </form>
                      ) : (
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate font-display text-sm font-semibold text-espresso">
                            {saved.name || fallbackTitle}
                          </span>
                          <button
                            type="button"
                            aria-label="Rename outfit"
                            onClick={() => {
                              setEditingId(saved.id);
                              setEditName(saved.name ?? '');
                            }}
                            className="text-clay hover:text-espresso"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                        </div>
                      )}

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          aria-label={saved.favorite ? 'Unfavorite' : 'Favorite'}
                          disabled={busy}
                          onClick={async () => {
                            setBusySavedId(saved.id);
                            try {
                              await onUpdateSavedOutfit(saved.id, { favorite: !saved.favorite });
                            } finally {
                              setBusySavedId(null);
                            }
                          }}
                          className={`rounded-full p-1.5 transition ${
                            saved.favorite
                              ? 'bg-rust-soft text-rust'
                              : 'bg-linen text-clay hover:text-espresso'
                          }`}
                        >
                          <Heart className={`h-3.5 w-3.5 ${saved.favorite ? 'fill-current' : ''}`} />
                        </button>
                        <button
                          type="button"
                          aria-label="Delete saved outfit"
                          disabled={busy}
                          onClick={async () => {
                            setBusySavedId(saved.id);
                            try {
                              await onDeleteSavedOutfit(saved.id);
                            } finally {
                              setBusySavedId(null);
                            }
                          }}
                          className="rounded-full bg-linen p-1.5 text-clay transition hover:bg-rust-soft hover:text-rust"
                        >
                          {busy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <MiniSlot item={top} label="Top" />
                      <MiniSlot item={bottom} label="Bottom" />
                      <MiniSlot item={footwear ?? layer} label={footwear ? 'Shoes' : 'Layer'} />
                    </div>

                    <div className="mt-2.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-[10px] text-taupe">
                        <span className="rounded-full bg-oat/80 px-2 py-0.5 font-medium tabular-nums text-espresso">
                          {saved.times_worn}× worn
                        </span>
                        {saved.occasion && (
                          <span className="rounded-full bg-linen px-2 py-0.5 capitalize">
                            {saved.occasion.replace('_', ' ')}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setBusySavedId(saved.id);
                          try {
                            await onLogOutfitWear({
                              top,
                              bottom,
                              layer,
                              footwear,
                              savedOutfitId: saved.id,
                            });
                          } finally {
                            setBusySavedId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-espresso px-2.5 py-1 text-[10px] font-semibold text-cream transition hover:bg-cognac disabled:opacity-50"
                      >
                        <Check className="h-3 w-3" /> Worn Today
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
};
