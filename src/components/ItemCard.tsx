import React from 'react';
import { Trash2, CheckCircle2, Scissors, Shirt } from 'lucide-react';
import { getHemBadge } from '../features/advisor/fitRules';
import type { WardrobeItem } from '../lib/types';

interface ItemCardProps {
  item: WardrobeItem;
  targetInseam?: number;
  onDelete?: (id: string) => void;
  onMarkOwned?: (id: string) => void;
  compact?: boolean;
}

export const ItemCard: React.FC<ItemCardProps> = ({
  item,
  targetInseam = 26.5,
  onDelete,
  onMarkOwned,
  compact = false,
}) => {
  const hemBadge = getHemBadge(item.category, item.inseam_in, targetInseam, item.sub_category);

  return (
    <div className="group flex flex-col overflow-hidden rounded-2xl border border-sand/80 bg-cream shadow-cozy transition hover:border-clay/60">
      <div
        className={`relative flex items-center justify-center bg-oat/55 ${
          compact ? 'aspect-square' : 'aspect-[4/5]'
        }`}
      >
        {item.image_url ? (
          <img
            src={item.image_url}
            alt={item.name}
            loading="lazy"
            className="h-full w-full object-contain p-2.5"
          />
        ) : (
          <div className="flex flex-col items-center gap-1.5 text-clay">
            <Shirt className="h-8 w-8 stroke-[1.5]" />
            <span className="text-[11px] capitalize">{item.color.replace(/_/g, ' ')}</span>
          </div>
        )}

        {item.pending_sync ? (
          <span className="absolute left-2 top-2 rounded-full border border-cognac/20 bg-cognac-soft px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-cognac">
            Pending Sync
          </span>
        ) : item.status === 'wishlist' ? (
          <span className="absolute left-2 top-2 rounded-full border border-ochre/20 bg-ochre-soft px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-ochre">
            Wishlist
          </span>
        ) : null}
      </div>

      <div className="flex flex-1 flex-col gap-1.5 p-3">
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
          <span className="inline-flex items-center gap-1 rounded-full bg-oat/80 px-2 py-0.5 text-[10px] font-medium capitalize text-espresso">
            {item.hex_color && (
              <span
                className="inline-block h-2.5 w-2.5 shrink-0 rounded-full border border-espresso/15"
                style={{ backgroundColor: item.hex_color }}
              />
            )}
            {item.color.replace(/_/g, ' ')}
          </span>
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

        {(onDelete || (onMarkOwned && item.status === 'wishlist')) && (
          <div className="mt-auto flex items-center justify-end gap-1 pt-1">
            {onMarkOwned && item.status === 'wishlist' && (
              <button
                type="button"
                onClick={() => onMarkOwned(item.id)}
                className="flex items-center gap-1 rounded-lg bg-sage-soft px-2 py-1 text-[10px] font-semibold text-sage transition hover:bg-sage/20"
              >
                <CheckCircle2 className="h-3 w-3" /> Own
              </button>
            )}
            {onDelete && (
              <button
                type="button"
                onClick={() => onDelete(item.id)}
                aria-label={`Delete ${item.name}`}
                className="rounded-lg p-1.5 text-clay transition hover:bg-rust-soft hover:text-rust"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
