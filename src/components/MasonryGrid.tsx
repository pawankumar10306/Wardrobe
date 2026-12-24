import React, { useMemo } from 'react';
import { getEstimatedCardHeight, ItemCard } from './ItemCard';
import type { WardrobeItem } from '../lib/types';

interface MasonryGridProps {
  items: WardrobeItem[];
  targetInseam?: number;
  busyItemId?: string | null;
  onDelete?: (item: WardrobeItem) => void;
  onMarkOwned?: (item: WardrobeItem) => void;
  onEdit?: (item: WardrobeItem) => void;
}

const COLUMN_GAP_PX = 12;

export const MasonryGrid: React.FC<MasonryGridProps> = React.memo(({
  items,
  targetInseam = 26.5,
  busyItemId,
  onDelete,
  onMarkOwned,
  onEdit,
}) => {
  const columns = useMemo(() => {
    const left: WardrobeItem[] = [];
    const right: WardrobeItem[] = [];
    let leftHeight = 0;
    let rightHeight = 0;

    for (const item of items) {
      const est = getEstimatedCardHeight(item, targetInseam) + COLUMN_GAP_PX;
      if (leftHeight <= rightHeight) {
        left.push(item);
        leftHeight += est;
      } else {
        right.push(item);
        rightHeight += est;
      }
    }

    return [left, right] as const;
  }, [items, targetInseam]);

  return (
    <div className="grid grid-cols-2 items-start gap-3">
      {columns.map((columnItems, colIndex) => (
        <div key={colIndex} className="flex min-w-0 flex-col gap-3">
          {columnItems.map((item) => (
            <ItemCard
              key={item.id}
              item={item}
              targetInseam={targetInseam}
              busy={busyItemId === item.id}
              onDelete={onDelete}
              onMarkOwned={onMarkOwned}
              onEdit={onEdit}
            />
          ))}
        </div>
      ))}
    </div>
  );
});

MasonryGrid.displayName = 'MasonryGrid';
