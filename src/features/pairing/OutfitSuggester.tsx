import React, { useMemo, useState } from 'react';
import { RefreshCw, Info } from 'lucide-react';
import { generateOutfitSuggestions } from './colorMatrix';
import { getUndertoneBoostInfo } from '../undertone/rollingScore';
import { OutfitBoard } from '../../components/OutfitBoard';
import type { UserProfile, WardrobeItem } from '../../lib/types';

interface OutfitSuggesterProps {
  items: WardrobeItem[];
  profile: UserProfile;
}

const OCCASION_FILTERS = ['all', 'casual', 'smart_casual', 'formal', 'ethnic'];

export const OutfitSuggester: React.FC<OutfitSuggesterProps> = ({ items, profile }) => {
  const [occasion, setOccasion] = useState('all');
  const [offset, setOffset] = useState(0);

  const boostInfo = useMemo(
    () => getUndertoneBoostInfo(profile.undertone_scores),
    [profile.undertone_scores]
  );

  const suggestions = useMemo(
    () => generateOutfitSuggestions(items, profile.undertone_scores, occasion, 20),
    [items, profile.undertone_scores, occasion]
  );

  const visible = useMemo(() => {
    if (suggestions.length <= 5) return suggestions;
    const start = offset % suggestions.length;
    const slice = suggestions.slice(start, start + 5);
    return slice.length < 5 ? [...slice, ...suggestions.slice(0, 5 - slice.length)] : slice;
  }, [suggestions, offset]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 rounded-2xl border border-sand/80 bg-cream p-3.5 shadow-cozy">
        <div className="text-xs">
          <p className="font-display text-sm font-semibold text-espresso">
            Owned-Only Pairing Engine
          </p>
          <p className="mt-0.5 text-taupe">{boostInfo.statusLabel}</p>
        </div>
        {suggestions.length > 5 && (
          <button
            type="button"
            onClick={() => setOffset((n) => n + 5)}
            className="flex items-center gap-1.5 rounded-xl bg-oat px-3 py-1.5 text-xs font-semibold text-espresso transition hover:bg-sand/70"
          >
            <RefreshCw className="h-3.5 w-3.5 text-cognac" /> Next Set
          </button>
        )}
      </div>

      <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-1">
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

      {visible.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-3xl border border-dashed border-sand bg-cream/80 p-8 text-center text-sm text-taupe">
          <Info className="h-6 w-6 text-clay" />
          <p className="font-display font-semibold text-espresso">
            Not enough owned items to pair yet
          </p>
          <p className="text-xs">
            Add at least one owned top and one owned bottom for this occasion.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {visible.map((s) => (
            <OutfitBoard key={s.id} suggestion={s} />
          ))}
        </div>
      )}
    </div>
  );
};
