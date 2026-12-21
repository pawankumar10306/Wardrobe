-- ============================================================================
-- Migration: Add optional upper-body & footwear sizing columns to user_profile
-- Run once in Supabase Dashboard -> SQL Editor (safe to re-run / idempotent).
-- ============================================================================

alter table public.user_profile
  add column if not exists chest_in numeric(4, 1),
  add column if not exists shoulder_in numeric(4, 1),
  add column if not exists shirt_size text,
  add column if not exists shoe_size_uk numeric(3, 1);

comment on column public.user_profile.chest_in is 'Optional chest measurement in inches (upper body)';
comment on column public.user_profile.shoulder_in is 'Optional shoulder width in inches (upper body)';
comment on column public.user_profile.shirt_size is 'Optional preferred shirt/top size label (e.g. XS, S, M, L, XL, 38)';
comment on column public.user_profile.shoe_size_uk is 'Optional UK shoe size (e.g. 8)';
