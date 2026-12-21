import React from 'react';
import { Sparkles, Shirt } from 'lucide-react';
import type { OutfitSuggestion, WardrobeItem } from '../lib/types';

interface OutfitBoardProps {
  suggestion: OutfitSuggestion;
}

const SlotTile: React.FC<{ item?: WardrobeItem; label: string }> = ({ item, label }) => {
  if (!item) return null;
  return (
    <div className="flex flex-col items-center gap-1 rounded-xl bg-slate-50 p-2">
      <div className="flex aspect-square w-full items-center justify-center overflow-hidden rounded-lg bg-white">
        {item.image_url ? (
          <img
            src={item.image_url}
            alt={item.name}
            className="h-full w-full object-contain p-1.5"
          />
        ) : (
          <Shirt className="h-6 w-6 text-slate-300" />
        )}
      </div>
      <span className="text-[10px] font-medium uppercase tracking-wide text-slate-400">{label}</span>
      <span className="line-clamp-1 text-center text-[11px] font-medium text-slate-800">
        {item.name}
      </span>
      <span className="inline-flex items-center gap-1 text-[10px] capitalize text-slate-500">
        {item.hex_color && (
          <span
            className="inline-block h-2 w-2 rounded-full border border-black/15 shrink-0"
            style={{ backgroundColor: item.hex_color }}
          />
        )}
        {item.color.replace(/_/g, ' ')}
      </span>
    </div>
  );
};

export const OutfitBoard: React.FC<OutfitBoardProps> = ({ suggestion }) => {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <Sparkles className="h-4 w-4 text-teal-600" />
          <span className="text-sm font-semibold text-slate-900">Match Score: {suggestion.score}</span>
        </div>
        {suggestion.undertoneBoostPct > 0 && (
          <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-800">
            +{suggestion.undertoneBoostPct}% undertone boost
          </span>
        )}
      </div>

      <div className="grid grid-cols-3 gap-2">
        <SlotTile item={suggestion.top} label="Top" />
        <SlotTile item={suggestion.bottom} label="Bottom" />
        <SlotTile item={suggestion.footwear ?? suggestion.layer} label={suggestion.footwear ? 'Shoes' : 'Layer'} />
      </div>

      {suggestion.layer && suggestion.footwear && (
        <div className="mt-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-600">
          Optional layer: <span className="font-medium text-slate-800">{suggestion.layer.name}</span>
        </div>
      )}

      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {suggestion.reasons.map((reason) => (
          <span
            key={reason}
            className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-600"
          >
            {reason}
          </span>
        ))}
      </div>
    </div>
  );
};
