import React from 'react';
import { Trash2, CheckCircle2, Scissors, Shirt, Pencil, Loader2 } from 'lucide-react';
import { getHemBadge } from '../features/advisor/fitRules';
import { getColorSwatch } from '../lib/colors';
import type { WardrobeItem } from '../lib/types';

export function getItemMediaAspect(
  item: Pick<WardrobeItem, 'category' | 'sub_category'>,
  compact = false
): { aspectClass: string; heightRatio: number } {
  if (compact) {
    return { aspectClass: 'aspect-square', heightRatio: 1 };
  }
  const sub = (item.sub_category ?? '').toLowerCase();
  if (item.category === 'bottom' && !sub.includes('short')) {
    return { aspectClass: 'aspect-[2/3]', heightRatio: 1.5 };
  }
  if (item.category === 'footwear') {
    return { aspectClass: 'aspect-[4/3]', heightRatio: 0.75 };
  }
  return { aspectClass: 'aspect-square', heightRatio: 1 };
}

export function getEstimatedCardHeight(
  item: WardrobeItem,
  targetInseam = 26.5,
  columnWidth = 200
): number {
  const { heightRatio } = getItemMediaAspect(item);
  const imageHeight = columnWidth * heightRatio;
  const baseMetaHeight = 84;
  const hemHeight = getHemBadge(item.category, item.inseam_in, targetInseam, item.sub_category)
    ? 30
    : 0;
  const wishlistHeight = item.status === 'wishlist' ? 38 : 0;
  return imageHeight + baseMetaHeight + hemHeight + wishlistHeight;
}

interface ItemCardProps {
  item: WardrobeItem;
  targetInseam?: number;
  onDelete?: (item: WardrobeItem) => void;
  onMarkOwned?: (item: WardrobeItem) => void;
  onEdit?: (item: WardrobeItem) => void;
  busy?: boolean;
  compact?: boolean;
}

export const ItemCard: React.FC<ItemCardProps> = React.memo(({
  item,
  targetInseam = 26.5,
  onDelete,
  onMarkOwned,
  onEdit,
  busy = false,
  compact = false,
}) => {
  const hemBadge = getHemBadge(item.category, item.inseam_in, targetInseam, item.sub_category);
  const { aspectClass } = getItemMediaAspect(item, compact);

  return (
    <article className={`group flex flex-col overflow-clip rounded-2xl border border-sand/80 bg-cream shadow-cozy transition hover:border-clay/60 ${busy ? 'opacity-70' : ''}`}>
      <div
        className={`relative w-full shrink-0 overflow-clip bg-oat/55 ${aspectClass}`}
      >
        {item.image_url ? (
          <img
            src={item.image_url}
            alt={item.name}
            loading="lazy"
            decoding="async"
            className="absolute inset-0 h-full w-full object-contain p-2.5"
          />
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-clay">
            <Shirt className="h-8 w-8 stroke-[1.5]" />
            <span className="text-[11px] capitalize">{item.color.replace(/_/g, ' ')}</span>
          </div>
        )}

        {item.pending_sync ? (
          <span className="absolute left-2 top-2 z-10 rounded-full border border-cognac/20 bg-cognac-soft px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-cognac">
            Pending Sync
          </span>
        ) : item.status === 'wishlist' ? (
          <span className="absolute left-2 top-2 z-10 rounded-full border border-ochre/20 bg-ochre-soft px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-ochre">
            Wishlist
          </span>
        ) : null}

        {(onEdit || onDelete) && (
          <div className="absolute right-2 top-2 z-10 flex flex-col gap-1.5">
            {onEdit && !item.pending_sync && (
              <button
                type="button"
                disabled={busy}
                onClick={() => onEdit(item)}
                aria-label={`Edit ${item.name}`}
                className="flex h-7 w-7 items-center justify-center rounded-full border border-sand/80 bg-cream/90 text-taupe shadow-sm backdrop-blur-sm transition hover:bg-cream hover:text-espresso active:scale-95 disabled:opacity-50"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
            )}
            {onDelete && (
              <button
                type="button"
                disabled={busy}
                onClick={() => onDelete(item)}
                aria-label={`Delete ${item.name}`}
                className="flex h-7 w-7 items-center justify-center rounded-full border border-sand/80 bg-cream/90 text-clay shadow-sm backdrop-blur-sm transition hover:border-rust/30 hover:bg-rust-soft hover:text-rust active:scale-95 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-col gap-1.5 p-3">
        <div className="flex items-start justify-between gap-2">
          <h3 className="line-clamp-1 font-display text-[13px] font-semibold leading-snug text-espresso">
            {item.name}
          </h3>
          {item.price ? (
            <span className="shrink-0 text-[11px] font-semibold tabular-nums text-taupe">
              ₹{item.price}
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap gap-1">
          {(() => {
            const accents = (item.secondary_colors ?? []).filter(
              (c) => c && c.toLowerCase() !== item.color.toLowerCase()
            );
            const allLabels = [item.color, ...accents]
              .map((c) => c.replace(/_/g, ' '))
              .join(', ');
            return (
              <span
                title={allLabels}
                className="inline-flex items-center gap-1 rounded-full bg-oat/80 px-2 py-0.5 text-[10px] font-medium capitalize text-espresso"
              >
                <span className="inline-flex items-center -space-x-1">
                  <span
                    className="inline-block h-2.5 w-2.5 shrink-0 rounded-full border border-cream"
                    style={{ backgroundColor: getColorSwatch(item.color, item.hex_color) }}
                  />
                  {accents.map((accent) => (
                    <span
                      key={accent}
                      className="inline-block h-2.5 w-2.5 shrink-0 rounded-full border border-cream"
                      style={{ backgroundColor: getColorSwatch(accent) }}
                    />
                  ))}
                </span>
                <span>
                  {item.color.replace(/_/g, ' ')}
                  {accents.length > 0 ? ` +${accents.length}` : ''}
                </span>
              </span>
            );
          })()}
          {item.fit && (
            <span className="rounded-full bg-sage-soft px-2 py-0.5 text-[10px] font-medium capitalize text-sage">
              {item.fit.replace(/_/g, ' ')}
            </span>
          )}
        </div>

        {hemBadge && (
          <div className="flex items-center gap-1 rounded-lg bg-ochre-soft px-2 py-1 text-[10px] font-medium text-ochre">
            <Scissors className="h-3 w-3 shrink-0" />
            <span className="line-clamp-1">{hemBadge}</span>
          </div>
        )}

        {onMarkOwned && item.status === 'wishlist' && (
          <div className="mt-auto flex items-center justify-end pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => onMarkOwned(item)}
              className="flex items-center gap-1 rounded-lg bg-sage-soft px-2.5 py-1.5 text-[11px] font-semibold text-sage transition hover:bg-sage/20 active:scale-95 disabled:opacity-50"
            >
              {busy ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <CheckCircle2 className="h-3 w-3" />
              )}
              Own
            </button>
          </div>
        )}
      </div>
    </article>
  );
});

ItemCard.displayName = 'ItemCard';
