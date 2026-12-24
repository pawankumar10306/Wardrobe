import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Shirt, Layers, User, ShoppingBag, Plus, Lock, RefreshCw, Search, X } from 'lucide-react';
import { AuthGate } from './components/AuthGate';
import { MasonryGrid } from './components/MasonryGrid';
import { ConfirmDialog } from './components/ConfirmDialog';
import { ToastProvider, useToast } from './components/Toast';
import { AddItemModal } from './features/ingestion/AddItemModal';
import { consumeSharedPayload } from './features/ingestion/ShareHandler';
import { OutfitSuggester } from './features/pairing/OutfitSuggester';
import { CheckInModal } from './features/undertone/CheckInModal';
import { NextBuyView } from './features/advisor/NextBuyView';
import { getUndertoneBoostInfo } from './features/undertone/rollingScore';
import {
  createSavedOutfit,
  deleteItem,
  deleteSavedOutfit,
  generateNeatGarmentImage,
  updateItem,
  updateSavedOutfit,
  writeBootstrapCache,
} from './lib/supabase';
import { removeFromCache, syncItemsCache, syncPendingUploads } from './lib/syncQueue';
import type {
  CheckInLog,
  ItemStatus,
  SavedOutfit,
  UserProfile,
  WardrobeBootstrap,
  WardrobeItem,
} from './lib/types';

type TabId = 'wardrobe' | 'pair' | 'checkin' | 'buy';
type StatusFilter = 'all' | 'owned' | 'wishlist' | 'archived';

/**
 * Shared "optimistic update -> await server confirmation -> rollback on error" shape
 * used by most item/saved-outfit mutations below, so each handler only has to supply
 * its own optimistic patch and confirmed-state transform instead of re-deriving the
 * snapshot/try/catch/rollback boilerplate every time.
 */
async function runOptimistic<S>(
  snapshot: S,
  setState: React.Dispatch<React.SetStateAction<S>>,
  optimisticNext: (prev: S) => S,
  operation: () => Promise<(prev: S) => S>,
  onError: (err: unknown) => void,
  onSettled?: () => void
): Promise<void> {
  setState(optimisticNext);
  try {
    const confirmedNext = await operation();
    setState(confirmedNext);
  } catch (err) {
    setState(snapshot);
    onError(err);
  } finally {
    onSettled?.();
  }
}

const WardrobeShell: React.FC<{
  initialData: WardrobeBootstrap;
  isSyncing: boolean;
  onLock: () => void;
}> = ({ initialData, isSyncing, onLock }) => {
  const { showToast } = useToast();
  const [tab, setTab] = useState<TabId>('wardrobe');
  const [profile, setProfile] = useState<UserProfile>(initialData.profile);
  const [items, setItems] = useState<WardrobeItem[]>(initialData.items);
  const [recentCheckIns, setRecentCheckIns] = useState<CheckInLog[]>(
    initialData.recentCheckIns
  );
  const [savedOutfits, setSavedOutfits] = useState<SavedOutfit[]>(
    initialData.savedOutfits ?? []
  );
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [neatBusyIds, setNeatBusyIds] = useState<Set<string>>(() => new Set());

  const [showAdd, setShowAdd] = useState(false);
  const [addDefaultStatus, setAddDefaultStatus] = useState<ItemStatus>('owned');
  const [editingItem, setEditingItem] = useState<WardrobeItem | null>(null);
  const [sharedUrl, setSharedUrl] = useState<string | null>(null);
  const [sharedFile, setSharedFile] = useState<File | null>(null);
  const [pendingDelete, setPendingDelete] = useState<WardrobeItem | null>(null);

  // Sync incoming background refresh into shell state
  useEffect(() => {
    setProfile(initialData.profile);
    setItems(initialData.items);
    setRecentCheckIns(initialData.recentCheckIns);
    setSavedOutfits(initialData.savedOutfits ?? []);
  }, [initialData]);

  // Keep offline & instant-boot cache fresh whenever state changes
  useEffect(() => {
    writeBootstrapCache({ profile, items, recentCheckIns, savedOutfits });
    void syncItemsCache(items);
  }, [profile, items, recentCheckIns, savedOutfits]);

  // Flush offline outbox on load / reconnect & handle share_target
  useEffect(() => {
    const flush = async () => {
      const { synced } = await syncPendingUploads();
      if (synced.length > 0) {
        setItems((prev) => {
          const map = new Map(synced.map((s) => [s.localId, s.item]));
          return prev.map((it) => map.get(it.id) ?? it);
        });
        showToast({
          message: `Synced ${synced.length} offline item${synced.length > 1 ? 's' : ''}.`,
          variant: 'success',
        });
      }
    };

    void flush();
    window.addEventListener('online', flush);

    const checkIncomingShare = async () => {
      const payload = await consumeSharedPayload();
      if (payload && (payload.file || payload.url)) {
        setSharedFile(payload.file);
        setSharedUrl(payload.url);
        setEditingItem(null);
        setAddDefaultStatus('owned');
        setShowAdd(true);
      }
    };

    void checkIncomingShare();

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void checkIncomingShare();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.removeEventListener('online', flush);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [showToast]);

  const ownedItems = useMemo(() => items.filter((i) => i.status === 'owned'), [items]);
  const wishlistItems = useMemo(() => items.filter((i) => i.status === 'wishlist'), [items]);
  const archivedItems = useMemo(() => items.filter((i) => i.status === 'archived'), [items]);

  const statusScopedItems = useMemo(() => {
    if (statusFilter === 'owned') return ownedItems;
    if (statusFilter === 'wishlist') return wishlistItems;
    if (statusFilter === 'archived') return archivedItems;
    return items.filter((i) => i.status !== 'archived');
  }, [items, ownedItems, wishlistItems, archivedItems, statusFilter]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { all: statusScopedItems.length };
    for (const item of statusScopedItems) {
      counts[item.category] = (counts[item.category] ?? 0) + 1;
    }
    return counts;
  }, [statusScopedItems]);

  const filteredWardrobe = useMemo(() => {
    const byCategory =
      categoryFilter === 'all'
        ? statusScopedItems
        : statusScopedItems.filter((i) => i.category === categoryFilter);
    const q = searchQuery.trim().toLowerCase();
    if (!q) return byCategory;
    return byCategory.filter((item) => {
      const haystack = [
        item.name,
        item.sub_category,
        item.color,
        ...(item.secondary_colors ?? []),
        item.pattern ?? '',
        item.fabric ?? '',
        item.brand ?? '',
        item.size ?? '',
        item.fit ?? '',
        item.notes ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [statusScopedItems, categoryFilter, searchQuery]);

  const boostInfo = useMemo(
    () => getUndertoneBoostInfo(profile.undertone_scores),
    [profile.undertone_scores]
  );

  const openAddModal = useCallback((defaultStatus: ItemStatus = 'owned') => {
    setEditingItem(null);
    setSharedUrl(null);
    setSharedFile(null);
    setAddDefaultStatus(defaultStatus);
    setShowAdd(true);
  }, []);

  const openEditModal = useCallback((item: WardrobeItem) => {
    setSharedUrl(null);
    setSharedFile(null);
    setEditingItem(item);
    setShowAdd(true);
  }, []);

  const runBackgroundNeatEnhance = useCallback(
    async (target: WardrobeItem, notifyOnError = false) => {
      setNeatBusyIds((prev) => new Set(prev).add(target.id));
      try {
        const { item: enhanced } = await generateNeatGarmentImage(target.id, true);
        setItems((prev) => prev.map((i) => (i.id === enhanced.id ? enhanced : i)));
        showToast({
          message: `Ironed look ready for "${enhanced.name}". Tap ✨ to toggle.`,
          variant: 'success',
          durationMs: 2600,
        });
      } catch (err) {
        if (notifyOnError) {
          showToast({
            message: (err as Error).message || 'Could not generate ironed look — keeping original.',
            variant: 'error',
          });
        }
      } finally {
        setNeatBusyIds((prev) => {
          const next = new Set(prev);
          next.delete(target.id);
          return next;
        });
      }
    },
    [showToast]
  );

  const handleToggleNeat = useCallback(
    async (target: WardrobeItem) => {
      if (target.neat_image_url) {
        const nextActive: 'original' | 'neat' =
          target.active_image === 'neat' ? 'original' : 'neat';
        await runOptimistic(
          items,
          setItems,
          (prev) =>
            prev.map((i) =>
              i.id === target.id
                ? {
                    ...i,
                    active_image: nextActive,
                    image_url:
                      nextActive === 'neat'
                        ? (i.neat_image_url ?? i.image_url)
                        : (i.original_image_url ?? i.image_url),
                  }
                : i
            ),
          async () => {
            const { item } = await updateItem(target.id, { active_image: nextActive });
            return (prev) => prev.map((i) => (i.id === item.id ? item : i));
          },
          (err) =>
            showToast({
              message: (err as Error).message || 'Could not switch image.',
              variant: 'error',
            })
        );
        return;
      }

      await runBackgroundNeatEnhance(target, true);
    },
    [items, runBackgroundNeatEnhance, showToast]
  );

  const handleCreated = useCallback(
    (item: WardrobeItem, queued = false) => {
      setItems((prev) => [item, ...prev]);
      if (queued) {
        showToast({
          message: `Saved "${item.name}" offline — will sync automatically.`,
          variant: 'info',
        });
      } else if (item.status === 'wishlist') {
        showToast({
          message: `Added "${item.name}" to Wishlist.`,
          variant: 'success',
          actionLabel: 'View',
          onAction: () => setTab('buy'),
        });
      } else {
        showToast({
          message: `Added "${item.name}" to Wardrobe.`,
          variant: 'success',
        });
      }
    },
    [showToast]
  );

  const handleUpdated = useCallback(
    (updated: WardrobeItem) => {
      setItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
      showToast({
        message: `Updated "${updated.name}".`,
        variant: 'success',
      });
    },
    [showToast]
  );

  const handleConfirmDelete = useCallback(async () => {
    const target = pendingDelete;
    if (!target) return;
    setPendingDelete(null);
    setBusyItemId(target.id);

    await runOptimistic(
      items,
      setItems,
      (prev) => prev.filter((i) => i.id !== target.id),
      async () => {
        if (!target.id.startsWith('local-')) {
          await deleteItem(target.id);
        }
        await removeFromCache(target.id);
        showToast({ message: `Deleted "${target.name}".`, variant: 'success' });
        return (prev) => prev; // optimistic removal already reflects the final state
      },
      (err) =>
        showToast({
          message: (err as Error).message || 'Could not delete item.',
          variant: 'error',
        }),
      () => setBusyItemId(null)
    );
  }, [pendingDelete, items, showToast]);

  const handleMarkOwned = useCallback(
    async (target: WardrobeItem) => {
      setBusyItemId(target.id);
      await runOptimistic(
        items,
        setItems,
        (prev) => prev.map((i) => (i.id === target.id ? { ...i, status: 'owned' } : i)),
        async () => {
          const { item } = await updateItem(target.id, { status: 'owned' });
          showToast({ message: `Moved "${item.name}" to Owned.`, variant: 'success' });
          return (prev) => prev.map((i) => (i.id === target.id ? item : i));
        },
        (err) =>
          showToast({
            message: (err as Error).message || 'Could not update item.',
            variant: 'error',
          }),
        () => setBusyItemId(null)
      );
    },
    [items, showToast]
  );

  const handleLogWear = useCallback(
    async (target: WardrobeItem) => {
      const nextCount = (target.times_worn ?? 0) + 1;
      const nextLastWorn = new Date().toISOString();
      setBusyItemId(target.id);

      await runOptimistic(
        items,
        setItems,
        (prev) =>
          prev.map((i) =>
            i.id === target.id ? { ...i, times_worn: nextCount, last_worn_at: nextLastWorn } : i
          ),
        async () => {
          const { item } = await updateItem(target.id, { logWear: true });
          const loggedCount = item.times_worn ?? nextCount;
          const cpw =
            item.price && item.price > 0 && loggedCount > 0
              ? ` · ₹${Math.round(item.price / loggedCount)}/wear`
              : '';
          showToast({
            message: `Logged wear #${loggedCount} for "${item.name}"${cpw}.`,
            variant: 'success',
            durationMs: 2200,
          });
          return (prev) => prev.map((i) => (i.id === target.id ? item : i));
        },
        (err) =>
          showToast({
            message: (err as Error).message || 'Could not log wear.',
            variant: 'error',
          }),
        () => setBusyItemId(null)
      );
    },
    [items, showToast]
  );

  const handleSaveOutfit = useCallback(
    async (payload: {
      top: WardrobeItem;
      bottom: WardrobeItem;
      layer?: WardrobeItem;
      footwear?: WardrobeItem;
      occasion?: string;
    }) => {
      const existing = savedOutfits.find(
        (o) =>
          o.top_id === payload.top.id &&
          o.bottom_id === payload.bottom.id &&
          (o.footwear_id ?? null) === (payload.footwear?.id ?? null)
      );
      if (existing) {
        try {
          await deleteSavedOutfit(existing.id);
          setSavedOutfits((prev) => prev.filter((o) => o.id !== existing.id));
          showToast({ message: 'Removed from Saved Outfits.', variant: 'info' });
        } catch (err) {
          showToast({
            message: (err as Error).message || 'Could not remove saved outfit.',
            variant: 'error',
          });
        }
        return;
      }

      try {
        const { outfit } = await createSavedOutfit({
          name: `${payload.top.name} + ${payload.bottom.name}`,
          top_id: payload.top.id,
          bottom_id: payload.bottom.id,
          layer_id: payload.layer?.id ?? null,
          footwear_id: payload.footwear?.id ?? null,
          occasion: payload.occasion ?? null,
          favorite: true,
        });
        setSavedOutfits((prev) => [outfit, ...prev]);
        showToast({ message: 'Saved outfit to Pair → Saved.', variant: 'success' });
      } catch (err) {
        showToast({
          message: (err as Error).message || 'Could not save outfit.',
          variant: 'error',
        });
      }
    },
    [savedOutfits, showToast]
  );

  const handleUpdateSavedOutfit = useCallback(
    async (id: string, patch: Partial<Pick<SavedOutfit, 'name' | 'favorite'>>) => {
      await runOptimistic(
        savedOutfits,
        setSavedOutfits,
        (prev) => prev.map((o) => (o.id === id ? { ...o, ...patch } : o)),
        async () => {
          const { outfit } = await updateSavedOutfit(id, patch);
          return (prev) => prev.map((o) => (o.id === id ? outfit : o));
        },
        (err) =>
          showToast({
            message: (err as Error).message || 'Could not update saved outfit.',
            variant: 'error',
          })
      );
    },
    [savedOutfits, showToast]
  );

  const handleDeleteSavedOutfit = useCallback(
    async (id: string) => {
      await runOptimistic(
        savedOutfits,
        setSavedOutfits,
        (prev) => prev.filter((o) => o.id !== id),
        async () => {
          await deleteSavedOutfit(id);
          showToast({ message: 'Deleted saved outfit.', variant: 'success' });
          return (prev) => prev; // optimistic removal already reflects the final state
        },
        (err) =>
          showToast({
            message: (err as Error).message || 'Could not delete saved outfit.',
            variant: 'error',
          })
      );
    },
    [savedOutfits, showToast]
  );

  const handleLogOutfitWear = useCallback(
    async (payload: {
      top?: WardrobeItem;
      bottom?: WardrobeItem;
      layer?: WardrobeItem;
      footwear?: WardrobeItem;
      savedOutfitId?: string;
    }) => {
      const wearItems = [payload.top, payload.bottom, payload.layer, payload.footwear].filter(
        (i): i is WardrobeItem => Boolean(i && !i.id.startsWith('local-'))
      );
      const uniqueIds = Array.from(new Set(wearItems.map((i) => i.id)));
      const nowIso = new Date().toISOString();

      const prevItems = items;
      const prevOutfits = savedOutfits;

      // Optimistic updates for constituent garments + optional saved outfit
      setItems((prev) =>
        prev.map((i) =>
          uniqueIds.includes(i.id)
            ? { ...i, times_worn: (i.times_worn ?? 0) + 1, last_worn_at: nowIso }
            : i
        )
      );
      if (payload.savedOutfitId) {
        setSavedOutfits((prev) =>
          prev.map((o) =>
            o.id === payload.savedOutfitId
              ? { ...o, times_worn: (o.times_worn ?? 0) + 1, last_worn_at: nowIso }
              : o
          )
        );
      }

      const outfitId = payload.savedOutfitId;
      const [itemSettled, outfitSettled] = await Promise.all([
        Promise.allSettled(uniqueIds.map((id) => updateItem(id, { logWear: true }))),
        outfitId
          ? updateSavedOutfit(outfitId, { logWear: true }).then(
              (value) => ({ status: 'fulfilled' as const, value }),
              (reason) => ({ status: 'rejected' as const, reason })
            )
          : Promise.resolve(null),
      ]);

      // Apply confirmed server state per item; roll back only the ones that actually
      // failed, instead of discarding every optimistic update on a single failure.
      const settledById = new Map(uniqueIds.map((id, idx) => [id, itemSettled[idx]]));
      setItems((prev) =>
        prev.map((i) => {
          const settled = settledById.get(i.id);
          if (!settled) return i;
          if (settled.status === 'fulfilled') return settled.value.item;
          return prevItems.find((p) => p.id === i.id) ?? i;
        })
      );

      if (outfitSettled?.status === 'fulfilled') {
        setSavedOutfits((prev) =>
          prev.map((o) => (o.id === outfitSettled.value.outfit.id ? outfitSettled.value.outfit : o))
        );
      } else if (outfitSettled?.status === 'rejected' && outfitId) {
        setSavedOutfits((prev) =>
          prev.map((o) => (o.id === outfitId ? prevOutfits.find((p) => p.id === o.id) ?? o : o))
        );
      }

      const failedCount = itemSettled.filter((r) => r.status === 'rejected').length;
      const outfitFailed = outfitSettled?.status === 'rejected';
      if (failedCount === 0 && !outfitFailed) {
        showToast({
          message: `Logged outfit wear across ${uniqueIds.length} item${uniqueIds.length === 1 ? '' : 's'}.`,
          variant: 'success',
          durationMs: 2200,
        });
      } else {
        const succeededCount = uniqueIds.length - failedCount;
        showToast({
          message: `Logged wear for ${succeededCount}/${uniqueIds.length} item${uniqueIds.length === 1 ? '' : 's'}${
            outfitFailed ? '; saved outfit update failed' : ''
          }.`,
          variant: failedCount === uniqueIds.length && outfitFailed ? 'error' : 'info',
        });
      }
    },
    [items, savedOutfits, showToast]
  );

  const handleCheckInUpdated = useCallback((updatedProfile: UserProfile, log: CheckInLog) => {
    setProfile(updatedProfile);
    setRecentCheckIns((prev) => [log, ...prev].slice(0, 10));
  }, []);

  const handleProfileUpdated = useCallback((updatedProfile: UserProfile) => {
    setProfile(updatedProfile);
  }, []);

  const handleLockClick = useCallback(() => {
    onLock();
    showToast({ message: 'Wardrobe locked.', variant: 'info', durationMs: 2200 });
  }, [onLock, showToast]);

  const navItems: Array<{ id: TabId; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'wardrobe', label: 'Wardrobe', icon: <Shirt className="h-5 w-5" /> },
    { id: 'pair', label: 'Pair', icon: <Layers className="h-5 w-5" /> },
    { id: 'checkin', label: 'Me', icon: <User className="h-5 w-5" /> },
    {
      id: 'buy',
      label: 'Buy',
      icon: <ShoppingBag className="h-5 w-5" />,
      badge: wishlistItems.length > 0 ? wishlistItems.length : undefined,
    },
  ];

  return (
    <div className="min-h-screen bg-linen pb-24">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-sand/80 bg-cream/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-lg items-center justify-between px-4 py-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-display text-xl font-semibold leading-none tracking-tight text-espresso">
                Wardrobe
              </h1>
              {isSyncing && (
                <span className="inline-flex items-center gap-1 rounded-full bg-oat px-2 py-0.5 text-[10px] font-medium text-taupe">
                  <RefreshCw className="h-2.5 w-2.5 animate-spin" /> Syncing
                </span>
              )}
            </div>
            <p className="mt-1 text-[11px] text-taupe">
              {ownedItems.length} owned
              {wishlistItems.length > 0 ? ` · ${wishlistItems.length} wishlist` : ''} ·{' '}
              {boostInfo.dominant
                ? `${boostInfo.dominant} (+${boostInfo.boostPercent}%)`
                : 'undertone pending'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => openAddModal('owned')}
              className="flex items-center gap-1 rounded-xl bg-cognac px-3.5 py-2 text-xs font-semibold text-cream shadow-sm transition hover:bg-cognac-dark active:scale-[0.98]"
            >
              <Plus className="h-4 w-4" /> Add
            </button>
            <button
              type="button"
              onClick={handleLockClick}
              title="Lock Wardrobe"
              aria-label="Lock Wardrobe"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-sand bg-cream text-taupe transition hover:bg-oat hover:text-espresso active:scale-95"
            >
              <Lock className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main content */}
      <main className="mx-auto max-w-lg px-4 py-4">
        {tab === 'wardrobe' && (
          <div className="space-y-3">
            {/* Status filter */}
            <div className={`grid gap-1 rounded-xl bg-oat/75 p-1 ${archivedItems.length > 0 ? 'grid-cols-4' : 'grid-cols-3'}`}>
              {(
                [
                  { id: 'all', label: `All (${ownedItems.length + wishlistItems.length})` },
                  { id: 'owned', label: `Owned (${ownedItems.length})` },
                  { id: 'wishlist', label: `Wishlist (${wishlistItems.length})` },
                  ...(archivedItems.length > 0
                    ? [{ id: 'archived' as const, label: `Arch. (${archivedItems.length})` }]
                    : []),
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setStatusFilter(opt.id);
                    setCategoryFilter('all');
                  }}
                  className={`rounded-lg py-1.5 text-[11px] font-semibold transition ${
                    statusFilter === opt.id
                      ? 'bg-cream text-espresso shadow-sm'
                      : 'text-taupe hover:text-espresso'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Search bar */}
            {items.length > 3 && (
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-clay" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search name, color, brand, fabric…"
                  className="w-full rounded-xl border border-sand bg-cream/90 py-2 pl-8 pr-8 text-xs text-espresso outline-none transition placeholder:text-clay focus:border-cognac"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-clay hover:text-espresso"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}

            {/* Category filter chips */}
            <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-1">
              {['all', 'top', 'bottom', 'footwear', 'layer'].map((cat) => {
                const count = categoryCounts[cat] ?? 0;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium capitalize transition ${
                      categoryFilter === cat
                        ? 'bg-espresso text-cream shadow-sm'
                        : 'border border-sand bg-cream text-taupe hover:border-clay hover:text-espresso'
                    }`}
                  >
                    {cat}
                    {count > 0 ? ` (${count})` : ''}
                  </button>
                );
              })}
            </div>

            {filteredWardrobe.length === 0 ? (
              <div className="flex flex-col items-center gap-3 rounded-3xl border border-dashed border-sand bg-cream/80 p-10 text-center shadow-cozy">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-oat">
                  <Shirt className="h-7 w-7 stroke-[1.5] text-cognac" />
                </div>
                <div>
                  <p className="font-display text-base font-semibold text-espresso">
                    {items.length === 0
                      ? 'Your rack is empty'
                      : `No ${statusFilter === 'all' ? '' : `${statusFilter} `}${categoryFilter === 'all' ? 'items' : `${categoryFilter}s`} here`}
                  </p>
                  <p className="mt-0.5 text-xs text-taupe">
                    {items.length === 0
                      ? 'Tap Add to snap a garment or paste a shopping link.'
                      : 'Try another filter or add a new item.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openAddModal(statusFilter === 'wishlist' ? 'wishlist' : 'owned')}
                  className="rounded-xl bg-cognac px-4 py-2 text-xs font-semibold text-cream shadow-sm hover:bg-cognac-dark"
                >
                  {statusFilter === 'wishlist' ? '+ Add Wishlist Item' : '+ Add Item'}
                </button>
              </div>
            ) : (
              <MasonryGrid
                items={filteredWardrobe}
                targetInseam={profile.target_inseam}
                busyItemId={busyItemId}
                neatBusyIds={neatBusyIds}
                onDelete={setPendingDelete}
                onMarkOwned={handleMarkOwned}
                onLogWear={handleLogWear}
                onToggleNeat={handleToggleNeat}
                onEdit={openEditModal}
              />
            )}
          </div>
        )}

        {tab === 'pair' && (
          <OutfitSuggester
            items={items}
            profile={profile}
            savedOutfits={savedOutfits}
            onSaveOutfit={handleSaveOutfit}
            onUpdateSavedOutfit={handleUpdateSavedOutfit}
            onDeleteSavedOutfit={handleDeleteSavedOutfit}
            onLogOutfitWear={handleLogOutfitWear}
          />
        )}

        {tab === 'checkin' && (
          <CheckInModal
            profile={profile}
            recentCheckIns={recentCheckIns}
            onUpdated={handleCheckInUpdated}
            onProfileUpdated={handleProfileUpdated}
          />
        )}

        {tab === 'buy' && (
          <NextBuyView
            items={items}
            profile={profile}
            busyItemId={busyItemId}
            onItemCreated={(item) => handleCreated(item, false)}
            onAddWishlist={() => openAddModal('wishlist')}
            onMarkOwned={handleMarkOwned}
            onDelete={setPendingDelete}
            onEdit={openEditModal}
          />
        )}
      </main>

      {/* Bottom 4-Tab Nav */}
      <nav
        aria-label="Primary navigation"
        className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-sand/90 bg-cream/95 backdrop-blur-md"
      >
        <div className="mx-auto grid max-w-lg grid-cols-4 px-2">
          {navItems.map((nav) => {
            const active = tab === nav.id;
            return (
              <button
                key={nav.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => setTab(nav.id)}
                className={`relative flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-medium transition ${
                  active ? 'text-cognac' : 'text-clay hover:text-espresso'
                }`}
              >
                {active && (
                  <span className="absolute top-0 h-0.5 w-8 rounded-full bg-cognac" />
                )}
                <span className="relative">
                  {nav.icon}
                  {nav.badge !== undefined && (
                    <span className="absolute -right-2 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-ochre px-1 text-[9px] font-bold text-cream">
                      {nav.badge}
                    </span>
                  )}
                </span>
                <span>{nav.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <AddItemModal
        open={showAdd}
        onClose={() => {
          setShowAdd(false);
          setSharedUrl(null);
          setSharedFile(null);
          setEditingItem(null);
        }}
        onCreated={handleCreated}
        onUpdated={handleUpdated}
        profile={profile}
        existingItems={items}
        initialUrl={sharedUrl}
        initialFile={sharedFile}
        defaultStatus={addDefaultStatus}
        editingItem={editingItem}
      />

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="Delete item?"
        description={
          pendingDelete
            ? `Remove "${pendingDelete.name}" permanently from your wardrobe? This cannot be undone.`
            : ''
        }
        confirmLabel="Delete"
        destructive
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
};

export default function App() {
  return (
    <ToastProvider>
      <AuthGate>
        {({ initialData, isSyncing, onLock }) => (
          <WardrobeShell initialData={initialData} isSyncing={isSyncing} onLock={onLock} />
        )}
      </AuthGate>
    </ToastProvider>
  );
}
