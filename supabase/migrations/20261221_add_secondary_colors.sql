-- ============================================================================
-- Migration: Add secondary_colors array for multi-color garments & footwear
-- Run once in Supabase Dashboard -> SQL Editor (safe to re-run / idempotent).
-- ============================================================================

alter table public.wardrobe_items
  add column if not exists secondary_colors text[] not null default array[]::text[];

comment on column public.wardrobe_items.secondary_colors is 'Up to 3 secondary/accent colors for colourblocked or multi-color items (e.g. ["navy", "grey"])';
