import React, { useMemo, useState } from 'react';
import {
  Link as LinkIcon,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Scissors,
  ShoppingBag,
  Sparkles,
} from 'lucide-react';
import { detectCapsuleGaps } from './gapDetector';
import { evaluateSuitability } from './fitRules';
import { importProductFromUrl } from '../ingestion/urlImporter';
import { createItem } from '../../lib/supabase';
import { ItemCard } from '../../components/ItemCard';
import type { ItemCategory, ScrapedProduct, UserProfile, WardrobeItem } from '../../lib/types';

interface NextBuyViewProps {
  items: WardrobeItem[];
  profile: UserProfile;
  onItemCreated: (item: WardrobeItem) => void;
  onMarkOwned: (id: string) => void;
  onDelete: (id: string) => void;
}

export const NextBuyView: React.FC<NextBuyViewProps> = ({
  items,
  profile,
  onItemCreated,
  onMarkOwned,
  onDelete,
}) => {
  const [urlInput, setUrlInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<ScrapedProduct | null>(null);

  const gaps = useMemo(
    () => detectCapsuleGaps(items, profile.undertone_scores),
    [items, profile.undertone_scores]
  );

  const missingGaps = gaps.filter((g) => g.isMissing);
  const wishlistItems = items.filter((i) => i.status === 'wishlist');

  const evaluation = useMemo(() => {
    if (!draft) return null;
    return evaluateSuitability(
      {
        name: draft.name,
        category: draft.category,
        sub_category: draft.sub_category,
        color: draft.color,
        fit: draft.fit,
        rise: draft.rise,
        inseam_in: draft.inseam_in,
        price: draft.price,
      },
      profile,
      gaps
    );
  }, [draft, profile, gaps]);

  const handleEvaluate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await importProductFromUrl(urlInput);
      setDraft(res);
    } catch (err) {
      setError((err as Error).message || 'Could not evaluate URL.');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveWishlist = async () => {
    if (!draft || !draft.name.trim()) {
      setError('Add a short item name before saving to wishlist.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const { item } = await createItem({
        name: draft.name.trim(),
        category: draft.category,
        sub_category: draft.sub_category || 'general',
        color: draft.color || 'neutral',
        fit: draft.fit || null,
        rise: draft.rise || null,
        inseam_in: draft.inseam_in ?? null,
        occasion: ['casual'],
        image_url: draft.image_url,
        source_url: draft.source_url,
        price: draft.price,
        status: 'wishlist',
      });
      onItemCreated(item);
      setDraft(null);
      setUrlInput('');
    } catch (err) {
      setError((err as Error).message || 'Failed to save wishlist item.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* URL Suitability Scorer */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-2 flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-teal-700" />
          <h2 className="text-sm font-semibold text-slate-900">Suitability Scorer</h2>
        </div>
        <p className="mb-3 text-xs text-slate-500">
          Paste a shopping URL to check fit rules, hem length ({profile.target_inseam}&quot; target),
          undertone match, and ₹{profile.monthly_budget} budget fit.
        </p>

        <form onSubmit={handleEvaluate} className="flex gap-2">
          <div className="relative flex-1">
            <LinkIcon className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="url"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="Myntra / Ajio / Zudio / Amazon URL"
              className="w-full rounded-xl border border-slate-300 py-2 pl-9 pr-3 text-xs outline-none focus:border-teal-600"
            />
          </div>
          <button
            type="submit"
            disabled={loading || !urlInput.trim()}
            className="flex shrink-0 items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50"
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Score'}
          </button>
        </form>

        {error && (
          <div className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</div>
        )}

        {draft && evaluation && (
          <div className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
            {draft.note && (
              <p className="text-[11px] text-amber-800 bg-amber-50 rounded-lg px-2.5 py-1.5">
                {draft.note}
              </p>
            )}

            <div className="flex items-start gap-3">
              {draft.image_url && (
                <img
                  src={draft.image_url}
                  alt={draft.name || 'Product'}
                  className="h-16 w-16 shrink-0 rounded-lg bg-white object-contain p-1"
                />
              )}
              <div className="flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-lg font-bold text-slate-900">{evaluation.score}/100</span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                      evaluation.verdict === 'strong_buy'
                        ? 'bg-emerald-100 text-emerald-800'
                        : evaluation.verdict === 'avoid'
                          ? 'bg-rose-100 text-rose-800'
                          : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {evaluation.verdict.replace('_', ' ')}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500">
                  Fit {evaluation.fitScore} · Color {evaluation.colorScore} · Budget{' '}
                  {evaluation.budgetScore}
                  {evaluation.gapBonus > 0 ? ` · Gap +${evaluation.gapBonus}` : ''}
                </p>
              </div>
            </div>

            {/* Quick editable lean fields (image, name, color, fit, inseam, price) */}
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                placeholder="Short name"
                className="col-span-2 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
              <select
                value={draft.category}
                onChange={(e) =>
                  setDraft({ ...draft, category: e.target.value as ItemCategory })
                }
                className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
              >
                <option value="top">Top</option>
                <option value="bottom">Bottom</option>
                <option value="footwear">Footwear</option>
                <option value="layer">Layer</option>
              </select>
              <input
                type="text"
                value={draft.color ?? ''}
                onChange={(e) => setDraft({ ...draft, color: e.target.value })}
                placeholder="Color (e.g. olive)"
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
              <input
                type="text"
                value={draft.fit ?? ''}
                onChange={(e) => setDraft({ ...draft, fit: e.target.value })}
                placeholder="Fit (slim_tapered)"
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
              <input
                type="number"
                step="0.5"
                value={draft.inseam_in ?? ''}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    inseam_in: e.target.value ? Number(e.target.value) : null,
                  })
                }
                placeholder='Inseam (e.g. 30)'
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
              <input
                type="number"
                value={draft.price ?? ''}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    price: e.target.value ? Number(e.target.value) : null,
                  })
                }
                placeholder="Price (₹)"
                className="col-span-2 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
            </div>

            {/* Flags & Badges */}
            {(evaluation.badges.length > 0 || evaluation.flags.length > 0) && (
              <div className="space-y-1">
                {evaluation.badges.map((b) => (
                  <div
                    key={b}
                    className="flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-1 text-[11px] font-medium text-teal-800"
                  >
                    {b.includes('Hem') ? (
                      <Scissors className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-teal-600" />
                    )}
                    <span>{b}</span>
                  </div>
                ))}
                {evaluation.flags.map((f) => (
                  <div
                    key={f}
                    className="flex items-center gap-1.5 rounded-lg bg-rose-50 px-2.5 py-1 text-[11px] font-medium text-rose-700"
                  >
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>{f}</span>
                  </div>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={handleSaveWishlist}
              disabled={saving}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-teal-700 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShoppingBag className="h-3.5 w-3.5" />}
              Save to Wishlist
            </button>
          </div>
        )}
      </div>

      {/* Capsule Gap Detector */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">Next-Buy Capsule Gaps</h3>
          <span className="text-[11px] font-medium text-slate-500">
            {missingGaps.length} of {gaps.length} open
          </span>
        </div>

        <div className="space-y-2">
          {gaps.map((gap) => (
            <div
              key={gap.slot}
              className={`rounded-xl border p-3 ${
                gap.isMissing
                  ? 'border-amber-200 bg-amber-50/40'
                  : 'border-slate-100 bg-slate-50 opacity-75'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold ${
                      gap.isMissing
                        ? 'bg-slate-900 text-white'
                        : 'bg-emerald-100 text-emerald-700'
                    }`}
                  >
                    {gap.isMissing ? gap.priority : '✓'}
                  </span>
                  <span className="text-xs font-semibold text-slate-900">{gap.label}</span>
                </div>
                <span className="text-[11px] text-slate-500">
                  {gap.ownedCount}/{gap.targetCount} owned
                </span>
              </div>
              {gap.isMissing && (
                <div className="mt-1.5 space-y-1 pl-7">
                  <p className="text-[11px] text-slate-600">{gap.rationale}</p>
                  <div className="flex flex-wrap items-center gap-1">
                    {gap.recommendedColors.map((c) => (
                      <span
                        key={c}
                        className="rounded-md bg-white px-1.5 py-0.5 text-[10px] font-medium capitalize text-slate-700 border border-slate-200"
                      >
                        {c.replace(/_/g, ' ')}
                      </span>
                    ))}
                    <span className="ml-auto text-[10px] font-medium text-teal-800">
                      Target ≤ ₹{gap.suggestedBudgetMax}
                    </span>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Wishlist */}
      {wishlistItems.length > 0 && (
        <div className="space-y-2">
          <h3 className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
            Wishlist ({wishlistItems.length})
          </h3>
          <div className="grid grid-cols-2 gap-3">
            {wishlistItems.map((item) => (
              <ItemCard
                key={item.id}
                item={item}
                targetInseam={profile.target_inseam}
                onMarkOwned={onMarkOwned}
                onDelete={onDelete}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
