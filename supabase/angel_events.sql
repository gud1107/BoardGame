-- ⚠️ If you re-run this file, run supabase/security_hardening.sql again afterwards.
-- 😇 천사 도우미 effect stats for /admin/games' 😇 천사 tab (2026-12-25; fold_* added the same day —
-- re-run the whole file if you ran an earlier copy, or folded-line events are silently dropped).
-- Paste this whole file into Supabase Dashboard → SQL Editor → Run.
-- Requires game_events.sql (is_site_admin) first. Only adds a table and
-- functions (no DROP or DELETE), so the editor won't ask for a
-- destructive-operation confirmation. Safe to re-run.
--
-- Question it answers: do first-timers who turn the angel on finish their
-- first match more often than those who don't?
--
-- Events (one row each, sent by src/lib/analytics/angelEvents.ts):
--   angel_on        detail = ask | card | toggle   (where it was turned on)
--   angel_off       detail = bubble | toggle
--   angel_decline   detail = ask                    ("괜찮아요")
--   angel_graduate  detail = ''                     (3 matches done)
--   first_start     detail = angel | declined | none   (cohort at the first match's start)
--   first_complete  detail = same cohort as its first_start (finished it myself)
--   first_takeover  detail = same cohort — dropped out and a takeover bot finished my seat
--   fold_seen       detail = nudge | quiet   (a line started folded — both corners crowded;
--                                             quiet = the wiggle was off: 2 folded lines ignored this match)
--   fold_open       detail = early | nudged | late | quiet   (the player opened it: before the 30s wiggle,
--                                             during/just after its two shakes, after it went still, wiggle off)
-- first_* are sent only by browsers that were new to that game when the
-- angel shipped (no 👋 first-visit card seen yet), once per game.

create table if not exists angel_events (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  game_id text not null,
  event text not null,
  detail text not null default '',
  device_id text
);
create index if not exists angel_events_created_idx on angel_events (created_at desc);
create index if not exists angel_events_event_idx on angel_events (event, detail);
alter table angel_events enable row level security;

-- Called by /api/analytics/angel (production only, automated browsers dropped).
create or replace function log_angel_event(
  p_device_id text,
  p_game_id text,
  p_event text,
  p_detail text
) returns void as $$
begin
  if p_game_id is null or p_game_id !~ '^[a-z0-9-]{1,48}$'
     or p_event not in ('angel_on', 'angel_off', 'angel_decline', 'angel_graduate', 'first_start', 'first_complete', 'first_takeover', 'fold_seen', 'fold_open')
     or coalesce(p_detail, '') !~ '^[a-z_]{0,16}$'
     or (p_device_id is not null and p_device_id !~ '^[0-9a-f-]{36}$') then
    return;
  end if;
  insert into angel_events (game_id, event, detail, device_id)
  values (p_game_id, p_event, coalesce(p_detail, ''), p_device_id);
end;
$$ language plpgsql security definer set search_path = public;
revoke all on function log_angel_event(text, text, text, text) from public, anon, authenticated;
grant execute on function log_angel_event(text, text, text, text) to service_role;

-- Counts per event × detail (rows and distinct browsers). p_ex_ip is accepted
-- (the admin page's "내 기록 제외" sends it) but unused: this table keeps no IP.
create or replace function admin_angel_stats(
  p_since timestamptz default null,
  p_ex_ip text default null,
  p_ex_device text default null
) returns table (
  event text,
  detail text,
  n bigint,
  devices bigint
) as $$
begin
  if not is_site_admin() then raise exception 'admin only' using errcode = '42501'; end if;
  return query
    select a.event, a.detail, count(*), count(distinct a.device_id)
    from angel_events a
    where (p_since is null or a.created_at >= p_since)
      and (p_ex_device is null or a.device_id is distinct from p_ex_device)
    group by 1, 2;
end;
$$ language plpgsql stable security definer set search_path = public;
revoke all on function admin_angel_stats(timestamptz, text, text) from public, anon;
grant execute on function admin_angel_stats(timestamptz, text, text) to authenticated;
