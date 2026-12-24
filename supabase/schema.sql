-- ============================================================================
-- Personal Wardrobe PWA — Supabase Schema (Mumbai region recommended)
-- ============================================================================
-- Security model:
--   ALL 3 tables have RLS enabled with ZERO public policies.
--   Reads and writes happen exclusively inside Vercel Serverless Functions
--   (/api/wardrobe.ts) using SUPABASE_SERVICE_ROLE_KEY behind APP_ACCESS_KEY.
--
-- Storage bucket (create in Supabase Dashboard -> Storage -> New bucket):
--   Name:   wardrobe-items
--   Public: OFF (PRIVATE! No public read or anon write policies.)
--   /api/wardrobe.ts uploads via service role and serves 1-hour signed URLs.
-- ============================================================================

create extension if not exists "pgcrypto";

-- 1. User Profile (single row 'default')
create table if not exists public.user_profile (
  id text primary key default 'default' check (id = 'default'),
  height_cm numeric(5, 1) not null default 163,
  weight_kg numeric(5, 1) not null default 55,
  waist_size numeric(4, 1) not null default 30,
  target_inseam numeric(4, 1) not null default 26.5,
  chest_in numeric(4, 1),
  shoulder_in numeric(4, 1),
  shirt_size text,
  shoe_size_uk numeric(3, 1),
  preferred_fits text[] not null default array['slim_tapered', 'straight', 'slim'],
  avoid_fits text[] not null default array['baggy', 'oversized', 'pleated', 'skinny', 'low_rise'],
  undertone_scores jsonb not null default '{"warm":0,"cool":0,"neutral":0,"sample_count":0}'::jsonb,
  color_affinity jsonb not null default '{}'::jsonb,
  monthly_budget integer not null default 1700,
  updated_at timestamptz not null default now()
);

insert into public.user_profile (id)
values ('default')
on conflict (id) do nothing;

-- 2. Wardrobe Items
create table if not exists public.wardrobe_items (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text not null check (category in ('top', 'bottom', 'footwear', 'layer')),
  sub_category text not null default 'general',
  color text not null default 'neutral',
  secondary_colors text[] not null default array[]::text[],
  hex_color text, -- e.g., '#556B2F'
  pattern text, -- e.g., 'solid', 'striped', 'checked', 'printed', 'textured'
  fabric text, -- e.g., 'cotton', 'linen', 'denim'
  season text[] not null default array['all_season']::text[],
  fit text,
  rise text,
  inseam_in numeric(4, 1),
  is_hemmed boolean not null default false,
  brand text,
  size text,
  purchase_date date,
  notes text,
  occasion text[] not null default array['casual'],
  image_url text,
  storage_path text,
  neat_storage_path text,
  active_image text not null default 'original' check (active_image in ('original', 'neat')),
  source_url text,
  price integer,
  times_worn integer not null default 0 check (times_worn >= 0),
  last_worn_at timestamptz,
  status text not null default 'owned' check (status in ('owned', 'wishlist', 'archived')),
  created_at timestamptz not null default now()
);

create index if not exists idx_wardrobe_items_status on public.wardrobe_items (status);
create index if not exists idx_wardrobe_items_category on public.wardrobe_items (category);

-- 3. Saved / Favorite Outfits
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

-- 4. Daily Check-In Logs (metadata only — photos are NEVER stored)
create table if not exists public.check_in_logs (
  id uuid primary key default gen_random_uuid(),
  detected_undertone text not null check (detected_undertone in ('warm', 'cool', 'neutral')),
  confidence numeric(3, 2) not null check (confidence >= 0 and confidence <= 1),
  lighting_quality text not null check (lighting_quality in ('good', 'mixed', 'poor')),
  detected_colors text[] not null default array[]::text[],
  white_balance_note text,
  created_at timestamptz not null default now()
);

create index if not exists idx_check_in_logs_created_at on public.check_in_logs (created_at desc);

-- ============================================================================
-- Enable Row Level Security with NO public policies
-- (Service role key bypasses RLS inside /api/* routes.)
-- ============================================================================
alter table public.user_profile enable row level security;
alter table public.wardrobe_items enable row level security;
alter table public.saved_outfits enable row level security;
alter table public.check_in_logs enable row level security;

-- Revoke direct access from anon & authenticated roles as defense-in-depth
revoke all on public.user_profile from anon, authenticated;
revoke all on public.wardrobe_items from anon, authenticated;
revoke all on public.saved_outfits from anon, authenticated;
revoke all on public.check_in_logs from anon, authenticated;
