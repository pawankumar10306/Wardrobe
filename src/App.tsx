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
    <div className="min-h-screen bg-linen pb-24">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-sand/80 bg-cream/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-lg items-center justify-between px-4 py-3">
          <div>
            <h1 className="font-display text-xl font-semibold leading-none tracking-tight text-espresso">
              Wardrobe
            </h1>
            <p className="mt-1 text-[11px] text-taupe">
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
              className="flex items-center gap-1 rounded-xl bg-cognac px-3.5 py-2 text-xs font-semibold text-cream shadow-sm transition hover:bg-cognac-dark active:scale-[0.98]"
            >
              <Plus className="h-4 w-4" /> Add
            </button>
            <button
              type="button"
              onClick={onLock}
              title="Lock Wardrobe"
              aria-label="Lock Wardrobe"
              className="rounded-xl border border-sand bg-cream p-2 text-taupe transition hover:bg-oat hover:text-espresso"
            >
              <Lock className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main content */}
      <main className="mx-auto max-w-lg px-4 py-4">
        {tab === 'wardrobe' && (
          <div className="space-y-3.5">
            <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-1">
              {['all', 'top', 'bottom', 'footwear', 'layer'].map((cat) => (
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
                </button>
              ))}
            </div>

            {filteredWardrobe.length === 0 ? (
              <div className="flex flex-col items-center gap-3 rounded-3xl border border-dashed border-sand bg-cream/80 p-10 text-center shadow-cozy">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-oat">
                  <Shirt className="h-7 w-7 stroke-[1.5] text-cognac" />
                </div>
                <div>
                  <p className="font-display text-base font-semibold text-espresso">
                    Your rack is empty
                  </p>
                  <p className="mt-0.5 text-xs text-taupe">
                    Tap Add to snap a garment or paste a shopping link.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAdd(true)}
                  className="rounded-xl bg-cognac px-4 py-2 text-xs font-semibold text-cream shadow-sm hover:bg-cognac-dark"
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
      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-sand/90 bg-cream/95 backdrop-blur-md">
        <div className="mx-auto grid max-w-lg grid-cols-4 px-2">
          {navItems.map((nav) => {
            const active = tab === nav.id;
            return (
              <button
                key={nav.id}
                type="button"
                onClick={() => setTab(nav.id)}
                className={`relative flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-medium transition ${
                  active ? 'text-cognac' : 'text-clay hover:text-espresso'
                }`}
              >
                {active && (
                  <span className="absolute top-0 h-0.5 w-8 rounded-full bg-cognac" />
                )}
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
