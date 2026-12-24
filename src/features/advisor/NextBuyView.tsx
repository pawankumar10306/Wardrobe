import React, { useMemo, useState } from 'react';
import {
  Link as LinkIcon,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Scissors,
  ShoppingBag,
  Sparkles,
  Plus,
} from 'lucide-react';
import { detectCapsuleGaps } from './gapDetector';
import { evaluateSuitability } from './fitRules';
import { evaluateCandidateUnlock, evaluateCapsuleCoverage } from '../pairing/capsuleAnalysis';
import { importProductFromUrl } from '../ingestion/urlImporter';
import { createItem } from '../../lib/supabase';
import { MasonryGrid } from '../../components/MasonryGrid';
import { useToast } from '../../components/Toast';
import type { ItemCategory, ScrapedProduct, UserProfile, WardrobeItem } from '../../lib/types';

interface NextBuyViewProps {
  items: WardrobeItem[];
  profile: UserProfile;
  busyItemId?: string | null;
  onItemCreated: (item: WardrobeItem) => void;
  onAddWishlist: () => void;
  onMarkOwned: (item: WardrobeItem) => void;
  onDelete: (item: WardrobeItem) => void;
  onEdit: (item: WardrobeItem) => void;
}

export const NextBuyView: React.FC<NextBuyViewProps> = ({
  items,
  profile,
  busyItemId,
  onItemCreated,
  onAddWishlist,
  onMarkOwned,
  onDelete,
  onEdit,
}) => {
  const { showToast } = useToast();
  const [urlInput, setUrlInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<ScrapedProduct | null>(null);

  const gaps = useMemo(
    () => detectCapsuleGaps(items, profile.undertone_scores),
    [items, profile.undertone_scores]
  );

  const capsuleCoverage = useMemo(
    () => evaluateCapsuleCoverage(items, profile.undertone_scores),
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

  const unlockReport = useMemo(() => {
    if (!draft) return null;
    return evaluateCandidateUnlock(
      {
        name: draft.name,
        category: draft.category,
        sub_category: draft.sub_category,
        color: draft.color || 'neutral',
        hex_color: draft.hex_color ?? null,
        fit: draft.fit,
        rise: draft.rise,
        occasion: draft.occasion,
        price: draft.price,
      },
      items,
      profile.undertone_scores,
      profile.monthly_budget || 1700
    );
  }, [draft, items, profile.undertone_scores, profile.monthly_budget]);

  const handleEvaluate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await importProductFromUrl(urlInput);
      setDraft(res);
      showToast(
        res.ok
          ? { message: `Scored product from ${res.merchant}.`, variant: 'success' }
          : res.name
            ? { message: `Extracted "${res.name}" from link — add price/photo if needed.`, variant: 'info' }
            : { message: 'Could not read all details — review or fill manually.', variant: 'info' }
      );
    } catch (err) {
      const msg = (err as Error).message || 'Could not evaluate URL.';
      setError(msg);
      showToast({ message: msg, variant: 'error' });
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
        occasion: draft.occasion?.length ? draft.occasion : ['casual'],
        image_url: draft.image_url,
        source_url: draft.source_url,
        price: draft.price,
        status: 'wishlist',
      });
      onItemCreated(item);
      setDraft(null);
      setUrlInput('');
      showToast({ message: `Added "${item.name}" to Wishlist.`, variant: 'success' });
    } catch (err) {
      const msg = (err as Error).message || 'Failed to save wishlist item.';
      setError(msg);
      showToast({ message: msg, variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* URL Suitability Scorer */}
      <div className="rounded-2xl border border-sand/80 bg-cream p-4 shadow-cozy">
        <div className="mb-1.5 flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-cognac" />
          <h2 className="font-display text-base font-semibold text-espresso">
            Suitability Scorer
          </h2>
        </div>
        <p className="mb-3 text-xs text-taupe">
          Paste a shopping URL to check fit rules, hem length ({profile.target_inseam}&quot; target),
          undertone match, and ₹{profile.monthly_budget} budget fit.
        </p>

        <form onSubmit={handleEvaluate} className="flex gap-2">
          <div className="relative flex-1">
            <LinkIcon className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-clay" />
            <input
              type="url"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="Myntra / Ajio / Zudio / Amazon URL"
              className="w-full rounded-xl border border-sand bg-linen/70 py-2 pl-9 pr-3 text-xs outline-none focus:border-cognac focus:bg-cream"
            />
          </div>
          <button
            type="submit"
            disabled={loading || !urlInput.trim()}
            className="flex shrink-0 items-center gap-1.5 rounded-xl bg-espresso px-3.5 py-2 text-xs font-semibold text-cream transition hover:bg-cognac disabled:opacity-50"
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Score'}
          </button>
        </form>

        {error && (
          <div className="mt-3 rounded-xl border border-rust/20 bg-rust-soft px-3 py-2 text-xs text-rust">
            {error}
          </div>
        )}

        {draft && evaluation && (
          <div className="mt-4 space-y-3 rounded-2xl border border-sand bg-linen/75 p-3">
            {draft.note && (
              <p className="rounded-lg bg-ochre-soft px-2.5 py-1.5 text-[11px] text-ochre">
                {draft.note}
              </p>
            )}

            <div className="flex items-start gap-3">
              {draft.image_url && (
                <img
                  src={draft.image_url}
                  alt={draft.name || 'Product'}
                  className="h-16 w-16 shrink-0 rounded-lg border border-sand/60 bg-cream object-contain p-1"
                />
              )}
              <div className="flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display text-xl font-semibold tabular-nums text-espresso">
                    {evaluation.score}/100
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                      evaluation.verdict === 'strong_buy'
                        ? 'bg-sage-soft text-sage'
                        : evaluation.verdict === 'avoid'
                          ? 'bg-rust-soft text-rust'
                          : 'bg-ochre-soft text-ochre'
                    }`}
                  >
                    {evaluation.verdict.replace('_', ' ')}
                  </span>
                </div>
                <p className="text-[11px] text-taupe">
                  Fit {evaluation.fitScore} · Color {evaluation.colorScore} · Budget{' '}
                  {evaluation.budgetScore}
                  {evaluation.gapBonus > 0 ? ` · Gap +${evaluation.gapBonus}` : ''}
                </p>
                {unlockReport && (
                  <p className="mt-0.5 text-[11px] font-medium text-cognac">
                    Unlocks {unlockReport.newOutfitsUnlocked} outfit
                    {unlockReport.newOutfitsUnlocked === 1 ? '' : 's'}
                    {unlockReport.costPerNewOutfit !== null
                      ? ` · ₹${unlockReport.costPerNewOutfit}/outfit`
                      : ''}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                placeholder="Short name"
                className="col-span-2 rounded-lg border border-sand bg-cream px-2.5 py-1.5 text-xs outline-none focus:border-cognac"
              />
              <select
                value={draft.category}
                onChange={(e) =>
                  setDraft({ ...draft, category: e.target.value as ItemCategory })
                }
                className="rounded-lg border border-sand bg-cream px-2 py-1.5 text-xs outline-none focus:border-cognac"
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
                className="rounded-lg border border-sand bg-cream px-2.5 py-1.5 text-xs outline-none focus:border-cognac"
              />
              <input
                type="text"
                value={draft.fit ?? ''}
                onChange={(e) => setDraft({ ...draft, fit: e.target.value })}
                placeholder="Fit (slim_tapered)"
                className="rounded-lg border border-sand bg-cream px-2.5 py-1.5 text-xs outline-none focus:border-cognac"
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
                placeholder="Inseam (e.g. 30)"
                className="rounded-lg border border-sand bg-cream px-2.5 py-1.5 text-xs outline-none focus:border-cognac"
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
                className="col-span-2 rounded-lg border border-sand bg-cream px-2.5 py-1.5 text-xs outline-none focus:border-cognac"
              />
            </div>

            {(evaluation.badges.length > 0 || evaluation.flags.length > 0) && (
              <div className="space-y-1">
                {evaluation.badges.map((b) => (
                  <div
                    key={b}
                    className="flex items-center gap-1.5 rounded-lg bg-cream px-2.5 py-1 text-[11px] font-medium text-sage"
                  >
                    {b.includes('Hem') ? (
                      <Scissors className="h-3.5 w-3.5 shrink-0 text-ochre" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-sage" />
                    )}
                    <span className="text-espresso">{b}</span>
                  </div>
                ))}
                {evaluation.flags.map((f) => (
                  <div
                    key={f}
                    className="flex items-center gap-1.5 rounded-lg bg-rust-soft px-2.5 py-1 text-[11px] font-medium text-rust"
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
              className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-cognac py-2.5 text-xs font-semibold text-cream transition hover:bg-cognac-dark disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ShoppingBag className="h-3.5 w-3.5" />
              )}
              Save to Wishlist
            </button>
          </div>
        )}
      </div>

      {/* 3-3-3 Mini-Capsule Coverage */}
      <div className="rounded-2xl border border-sand/80 bg-cream p-4 shadow-cozy">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-semibold text-espresso">
              3-3-3 Capsule Coverage
            </h3>
            <p className="mt-0.5 text-[11px] text-taupe">
              {capsuleCoverage.qualifyingTops}/3 tops · {capsuleCoverage.qualifyingBottoms}/3 bottoms ·{' '}
              {capsuleCoverage.qualifyingShoes}/3 shoes cross-matching
            </p>
          </div>
          <span className="font-display text-sm font-semibold tabular-nums text-cognac">
            {capsuleCoverage.viableOutfits}/{capsuleCoverage.targetOutfits}
          </span>
        </div>
        <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-sand/60">
          <div
            className="h-full rounded-full bg-cognac transition-all"
            style={{ width: `${capsuleCoverage.completionPct}%` }}
          />
        </div>
      </div>

      {/* Capsule Gap Detector */}
      <div className="rounded-2xl border border-sand/80 bg-cream p-4 shadow-cozy">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-display text-sm font-semibold text-espresso">
            Next-Buy Capsule Gaps
          </h3>
          <span className="text-[11px] font-medium text-taupe">
            {missingGaps.length} of {gaps.length} open
          </span>
        </div>

        <div className="space-y-2">
          {gaps.map((gap) => (
            <div
              key={gap.slot}
              className={`rounded-xl border p-3 ${
                gap.isMissing
                  ? 'border-ochre/25 bg-ochre-soft/50'
                  : 'border-sand/60 bg-linen/60 opacity-75'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold ${
                      gap.isMissing
                        ? 'bg-espresso text-cream'
                        : 'bg-sage-soft text-sage'
                    }`}
                  >
                    {gap.isMissing ? gap.priority : '✓'}
                  </span>
                  <span className="text-xs font-semibold text-espresso">{gap.label}</span>
                </div>
                <span className="text-[11px] tabular-nums text-taupe">
                  {gap.ownedCount}/{gap.targetCount} owned
                </span>
              </div>
              {gap.isMissing && (
                <div className="mt-1.5 space-y-1.5 pl-7">
                  <p className="text-[11px] text-taupe">{gap.rationale}</p>
                  <div className="flex flex-wrap items-center gap-1">
                    {gap.recommendedColors.map((c) => (
                      <span
                        key={c}
                        className="rounded-full border border-sand bg-cream px-2 py-0.5 text-[10px] font-medium capitalize text-espresso"
                      >
                        {c.replace(/_/g, ' ')}
                      </span>
                    ))}
                    <span className="ml-auto text-[10px] font-semibold tabular-nums text-cognac">
                      ≤ ₹{gap.suggestedBudgetMax}
                    </span>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Wishlist */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-taupe">
            Wishlist ({wishlistItems.length})
          </h3>
          <button
            type="button"
            onClick={onAddWishlist}
            className="inline-flex items-center gap-1 rounded-lg bg-oat px-2.5 py-1 text-[11px] font-semibold text-espresso transition hover:bg-sand/80"
          >
            <Plus className="h-3 w-3" /> Add Wishlist
          </button>
        </div>
        {wishlistItems.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-sand bg-cream/70 p-6 text-center text-xs text-taupe">
            No wishlist items yet. Score a shopping link above or add one directly.
          </div>
        ) : (
          <MasonryGrid
            items={wishlistItems}
            targetInseam={profile.target_inseam}
            busyItemId={busyItemId}
            onMarkOwned={onMarkOwned}
            onDelete={onDelete}
            onEdit={onEdit}
          />
        )}
      </div>
    </div>
  );
};
