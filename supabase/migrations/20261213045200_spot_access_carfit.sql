-- Phase 3: structured access intel + car-fit fields on spots.
-- Run this in the Supabase SQL Editor BEFORE merging/deploying Phase 3.
-- Safe to re-run. The Phase 3 client also degrades gracefully without it:
-- reads fall back to the legacy column list, and writes retry without the
-- new fields (with a warning) instead of failing the whole save.
-- Existing rows keep working untouched — every column is nullable.

alter table public.spots
  add column if not exists gate_opens time,
  add column if not exists gate_closes time,
  add column if not exists parking_type text,
  add column if not exists surface text,
  add column if not exists access_verified_at date,
  add column if not exists roller_suitability text,
  add column if not exists backdrop_type text,
  add column if not exists turnaround text,
  add column if not exists night_lighting text;

-- Keep enum-ish fields to the values the client offers (null = not noted).
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'spots_parking_type_check') then
    alter table public.spots add constraint spots_parking_type_check
      check (parking_type is null or parking_type in ('lot','street','garage','shoulder','none','permit'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'spots_surface_check') then
    alter table public.spots add constraint spots_surface_check
      check (surface is null or surface in ('paved','gravel','dirt','sand','grass'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'spots_roller_suitability_check') then
    alter table public.spots add constraint spots_roller_suitability_check
      check (roller_suitability is null or roller_suitability in ('great','ok','parked-only'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'spots_backdrop_type_check') then
    alter table public.spots add constraint spots_backdrop_type_check
      check (backdrop_type is null or backdrop_type in ('water','industrial','forest','urban','garage','open-sky','historic'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'spots_turnaround_check') then
    alter table public.spots add constraint spots_turnaround_check
      check (turnaround is null or turnaround in ('easy','tight','none'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'spots_night_lighting_check') then
    alter table public.spots add constraint spots_night_lighting_check
      check (night_lighting is null or night_lighting in ('bright','some','dark'));
  end if;
end $$;
