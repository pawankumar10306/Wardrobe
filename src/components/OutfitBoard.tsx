import React from 'react';
import { Sparkles, Shirt } from 'lucide-react';
import type { OutfitSuggestion, WardrobeItem } from '../lib/types';

interface OutfitBoardProps {
  suggestion: OutfitSuggestion;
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

export const OutfitBoard: React.FC<OutfitBoardProps> = React.memo(({ suggestion }) => {
  return (
    <div className="rounded-2xl border border-sand/80 bg-cream p-3.5 shadow-cozy">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Sparkles className="h-4 w-4 text-cognac" />
          <span className="font-display text-sm font-semibold tabular-nums text-espresso">
            Match {suggestion.score}
          </span>
        </div>
        {suggestion.undertoneBoostPct > 0 && (
          <span className="rounded-full bg-sage-soft px-2.5 py-0.5 text-[10px] font-semibold text-sage">
            +{suggestion.undertoneBoostPct}% undertone boost
          </span>
        )}
      </div>

      <div className="grid grid-cols-3 gap-2">
        <SlotTile item={suggestion.top} label="Top" />
        <SlotTile item={suggestion.bottom} label="Bottom" />
        <SlotTile
          item={suggestion.footwear ?? suggestion.layer}
          label={suggestion.footwear ? 'Shoes' : 'Layer'}
        />
      </div>

      {suggestion.layer && suggestion.footwear && (
        <div className="mt-2 rounded-lg border border-sand/60 bg-linen/70 px-2.5 py-1.5 text-[11px] text-taupe">
          Optional layer: <span className="font-medium text-espresso">{suggestion.layer.name}</span>
        </div>
      )}

      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {suggestion.reasons.map((reason) => (
          <span
            key={reason}
            className="rounded-full bg-oat/75 px-2.5 py-0.5 text-[10px] font-medium text-taupe"
          >
            {reason}
          </span>
        ))}
      </div>
    </div>
  );
});

OutfitBoard.displayName = 'OutfitBoard';
