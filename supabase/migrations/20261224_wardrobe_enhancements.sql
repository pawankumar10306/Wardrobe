-- ============================================================================
-- Migration: Wardrobe Tab Enhancements (2026-12-24)
-- Adds core look attributes (pattern, fabric, season), practical ownership
-- fields (brand, size, purchase_date, is_hemmed, notes), post-save neat image
-- fields (neat_storage_path, active_image), wear tracking (times_worn,
-- last_worn_at), 'archived' lifecycle status, and saved_outfits table.
-- Safe to re-run (idempotent) in Supabase Dashboard -> SQL Editor.
-- ============================================================================

-- 1. Core look, ownership, neat-image & wear-tracking columns on wardrobe_items
alter table public.wardrobe_items
  add column if not exists pattern text,
  add column if not exists fabric text,
  add column if not exists season text[] not null default array['all_season']::text[],
  add column if not exists brand text,
  add column if not exists size text,
  add column if not exists purchase_date date,
  add column if not exists is_hemmed boolean not null default false,
  add column if not exists notes text,
  add column if not exists neat_storage_path text,
  add column if not exists active_image text not null default 'original',
  add column if not exists times_worn integer not null default 0,
  add column if not exists last_worn_at timestamptz;

comment on column public.wardrobe_items.pattern is 'e.g. solid, striped, checked, printed, textured';
comment on column public.wardrobe_items.fabric is 'e.g. cotton, linen, denim, fleece, wool';
comment on column public.wardrobe_items.season is 'Array of: summer, monsoon, winter, all_season';
comment on column public.wardrobe_items.is_hemmed is 'True once tailored/hemmed (suppresses hem badge)';
comment on column public.wardrobe_items.neat_storage_path is 'Optional AI-pressed/ironed studio cutout path in private wardrobe-items bucket';
comment on column public.wardrobe_items.active_image is 'Which image is displayed by default: original or neat';
comment on column public.wardrobe_items.times_worn is 'Simple wear counter for Cost-Per-Wear (price / times_worn)';

-- 2. Expand status check constraint to include 'archived'
do $$
begin
  alter table public.wardrobe_items drop constraint if exists wardrobe_items_status_check;
  alter table public.wardrobe_items
    add constraint wardrobe_items_status_check
    check (status in ('owned', 'wishlist', 'archived'));
end $$;

-- 3. Add check constraint for active_image
do $$
begin
  alter table public.wardrobe_items drop constraint if exists wardrobe_items_active_image_check;
  alter table public.wardrobe_items
    add constraint wardrobe_items_active_image_check
    check (active_image in ('original', 'neat'));
end $$;

-- 4. Ensure times_worn is non-negative
do $$
begin
  alter table public.wardrobe_items drop constraint if exists wardrobe_items_times_worn_check;
  alter table public.wardrobe_items
    add constraint wardrobe_items_times_worn_check
    check (times_worn >= 0);
end $$;

-- 5. Saved / Favorite Outfits table (ready for Pair tab)
create table if not exists public.saved_outfits (
  id uuid primary key default gen_random_uuid(),
  name text,
  top_id uuid references public.wardrobe_items(id) on delete set null,
  bottom_id uuid references public.wardrobe_items(id) on delete set null,
  layer_id uuid references public.wardrobe_items(id) on delete set null,
  footwear_id uuid references public.wardrobe_items(id) on delete set null,
  occasion text,
  favorite boolean not null default true,
  times_worn integer not null default 0 check (times_worn >= 0),
  last_worn_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_saved_outfits_favorite on public.saved_outfits (favorite);
create index if not exists idx_saved_outfits_created_at on public.saved_outfits (created_at desc);

-- Match existing security model: RLS enabled, ZERO public policies
alter table public.saved_outfits enable row level security;
revoke all on public.saved_outfits from anon, authenticated;
