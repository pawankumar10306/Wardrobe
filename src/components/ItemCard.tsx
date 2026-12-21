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
    <div className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div
        className={`relative flex items-center justify-center bg-slate-100 ${
          compact ? 'aspect-square' : 'aspect-[4/5]'
        }`}
      >
        {item.image_url ? (
          <img
            src={item.image_url}
            alt={item.name}
            loading="lazy"
            className="h-full w-full object-contain p-2"
          />
        ) : (
          <div className="flex flex-col items-center gap-1 text-slate-400">
            <Shirt className="h-8 w-8" />
            <span className="text-[11px] capitalize">{item.color.replace(/_/g, ' ')}</span>
          </div>
        )}
        {item.pending_sync ? (
          <span className="absolute left-2 top-2 rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-indigo-800">
            Pending Sync
          </span>
        ) : item.status === 'wishlist' ? (
          <span className="absolute left-2 top-2 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-800">
            Wishlist
          </span>
        ) : null}
      </div>

      <div className="flex flex-1 flex-col gap-1.5 p-2.5">
        <div className="flex items-start justify-between gap-2">
          <h3 className="line-clamp-1 text-xs font-semibold text-slate-900">{item.name}</h3>
          {item.price ? (
            <span className="shrink-0 text-[11px] font-medium text-slate-600">₹{item.price}</span>
          ) : null}
        </div>

        <div className="flex flex-wrap gap-1">
          <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] capitalize text-slate-700">
            {item.hex_color && (
              <span
                className="inline-block h-2.5 w-2.5 rounded-full border border-black/15 shrink-0"
                style={{ backgroundColor: item.hex_color }}
              />
            )}
            {item.color.replace(/_/g, ' ')}
          </span>
          {item.fit && (
            <span className="rounded-md bg-teal-50 px-1.5 py-0.5 text-[10px] capitalize text-teal-800">
              {item.fit.replace(/_/g, ' ')}
            </span>
          )}
        </div>

        {hemBadge && (
          <div className="flex items-center gap-1 rounded-md bg-amber-50 px-1.5 py-1 text-[10px] font-medium text-amber-800">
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
                className="flex items-center gap-1 rounded-lg bg-teal-50 px-2 py-1 text-[10px] font-semibold text-teal-800 hover:bg-teal-100"
              >
                <CheckCircle2 className="h-3 w-3" /> Own
              </button>
            )}
            {onDelete && (
              <button
                type="button"
                onClick={() => onDelete(item.id)}
                aria-label={`Delete ${item.name}`}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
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
