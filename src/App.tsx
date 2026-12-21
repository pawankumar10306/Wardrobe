import React, { useEffect, useMemo, useState } from 'react';
import { Shirt, Layers, ScanFace, ShoppingBag, Plus, Lock } from 'lucide-react';
import { AuthGate } from './components/AuthGate';
import { ItemCard } from './components/ItemCard';
import { AddItemModal } from './features/ingestion/AddItemModal';
import { consumeShareTarget } from './features/ingestion/ShareHandler';
import { OutfitSuggester } from './features/pairing/OutfitSuggester';
import { CheckInModal } from './features/undertone/CheckInModal';
import { NextBuyView } from './features/advisor/NextBuyView';
import { getUndertoneBoostInfo } from './features/undertone/rollingScore';
import { deleteItem, updateItem } from './lib/supabase';
import { removeFromCache, syncItemsCache, syncPendingUploads } from './lib/syncQueue';
import type { CheckInLog, UserProfile, WardrobeBootstrap, WardrobeItem } from './lib/types';

type TabId = 'wardrobe' | 'pair' | 'checkin' | 'buy';

const WardrobeShell: React.FC<{ initialData: WardrobeBootstrap; onLock: () => void }> = ({
  initialData,
  onLock,
}) => {
  const [tab, setTab] = useState<TabId>('wardrobe');
  const [profile, setProfile] = useState<UserProfile>(initialData.profile);
  const [items, setItems] = useState<WardrobeItem[]>(initialData.items);
  const [recentCheckIns, setRecentCheckIns] = useState<CheckInLog[]>(
    initialData.recentCheckIns
  );
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [showAdd, setShowAdd] = useState(false);
  const [sharedUrl, setSharedUrl] = useState<string | null>(null);

  // Mirror lightweight metadata to Dexie cache & flush offline outbox on load / reconnect
  useEffect(() => {
    void syncItemsCache(initialData.items);

    const flush = async () => {
      const { synced } = await syncPendingUploads();
      if (synced.length > 0) {
        setItems((prev) => {
          const map = new Map(synced.map((s) => [s.localId, s.item]));
          return prev.map((it) => map.get(it.id) ?? it);
        });
      }
    };

    void flush();
    window.addEventListener('online', flush);

    // Handle Android PWA share_target (/share?url=...&text=...)
    const incomingUrl = consumeShareTarget();
    if (incomingUrl) {
      setSharedUrl(incomingUrl);
      setShowAdd(true);
    }

    return () => window.removeEventListener('online', flush);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ownedItems = useMemo(() => items.filter((i) => i.status === 'owned'), [items]);
  const filteredWardrobe = useMemo(() => {
    if (categoryFilter === 'all') return items;
    return items.filter((i) => i.category === categoryFilter);
  }, [items, categoryFilter]);

  const boostInfo = useMemo(
    () => getUndertoneBoostInfo(profile.undertone_scores),
    [profile.undertone_scores]
  );

  const handleCreated = (item: WardrobeItem) => {
    setItems((prev) => {
      const next = [item, ...prev];
      void syncItemsCache(next);
      return next;
    });
  };

  const handleDelete = async (id: string) => {
    try {
      if (!id.startsWith('local-')) {
        await deleteItem(id);
      }
      await removeFromCache(id);
      setItems((prev) => prev.filter((i) => i.id !== id));
    } catch (err) {
      alert((err as Error).message || 'Could not delete item.');
    }
  };

  const handleMarkOwned = async (id: string) => {
    try {
      const { item } = await updateItem(id, { status: 'owned' });
      setItems((prev) => prev.map((i) => (i.id === id ? item : i)));
    } catch (err) {
      alert((err as Error).message || 'Could not update item.');
    }
  };

  const handleCheckInUpdated = (updatedProfile: UserProfile, log: CheckInLog) => {
    setProfile(updatedProfile);
    setRecentCheckIns((prev) => [log, ...prev].slice(0, 10));
  };

  const navItems: Array<{ id: TabId; label: string; icon: React.ReactNode }> = [
    { id: 'wardrobe', label: 'Wardrobe', icon: <Shirt className="h-5 w-5" /> },
    { id: 'pair', label: 'Pair', icon: <Layers className="h-5 w-5" /> },
    { id: 'checkin', label: 'Check-in', icon: <ScanFace className="h-5 w-5" /> },
    { id: 'buy', label: 'Buy', icon: <ShoppingBag className="h-5 w-5" /> },
  ];

  return (
    <div className="min-h-screen bg-slate-50 pb-24">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-lg items-center justify-between px-4 py-3">
          <div>
            <h1 className="text-base font-bold text-slate-900">Wardrobe</h1>
            <p className="text-[11px] text-slate-500">
              {ownedItems.length} owned ·{' '}
              {boostInfo.dominant
                ? `${boostInfo.dominant} (+${boostInfo.boostPercent}%)`
                : 'undertone pending'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAdd(true)}
              className="flex items-center gap-1 rounded-xl bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <Plus className="h-4 w-4" /> Add
            </button>
            <button
              type="button"
              onClick={onLock}
              title="Lock Wardrobe"
              aria-label="Lock Wardrobe"
              className="rounded-xl border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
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
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {['all', 'top', 'bottom', 'footwear', 'layer'].map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium capitalize ${
                    categoryFilter === cat
                      ? 'bg-slate-900 text-white'
                      : 'border border-slate-200 bg-white text-slate-600'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            {filteredWardrobe.length === 0 ? (
              <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
                <Shirt className="h-8 w-8 text-slate-300" />
                <div>
                  <p className="text-sm font-semibold text-slate-800">No items here yet</p>
                  <p className="text-xs text-slate-500">
                    Tap Add to scan a piece with your camera or paste a shopping URL.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAdd(true)}
                  className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
                >
                  + Add First Item
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                {filteredWardrobe.map((item) => (
                  <ItemCard
                    key={item.id}
                    item={item}
                    targetInseam={profile.target_inseam}
                    onDelete={handleDelete}
                    onMarkOwned={handleMarkOwned}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'pair' && <OutfitSuggester items={items} profile={profile} />}

        {tab === 'checkin' && (
          <CheckInModal
            profile={profile}
            recentCheckIns={recentCheckIns}
            onUpdated={handleCheckInUpdated}
          />
        )}

        {tab === 'buy' && (
          <NextBuyView
            items={items}
            profile={profile}
            onItemCreated={handleCreated}
            onMarkOwned={handleMarkOwned}
            onDelete={handleDelete}
          />
        )}
      </main>

      {/* Bottom 4-Tab Nav */}
      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto grid max-w-lg grid-cols-4">
          {navItems.map((nav) => {
            const active = tab === nav.id;
            return (
              <button
                key={nav.id}
                type="button"
                onClick={() => setTab(nav.id)}
                className={`flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-medium transition ${
                  active ? 'text-teal-700' : 'text-slate-400 hover:text-slate-700'
                }`}
              >
                {nav.icon}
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
        }}
        onCreated={(item) => handleCreated(item)}
        profile={profile}
        initialUrl={sharedUrl}
      />
    </div>
  );
};

export default function App() {
  return (
    <AuthGate>
      {({ initialData, onLock }) => (
        <WardrobeShell initialData={initialData} onLock={onLock} />
      )}
    </AuthGate>
  );
}
