-- touch_signals — mis-tap and time-pressure proxy for 짝짝짝 십이지, one row per board session.
--
-- Sent by the game board (`src/lib/analytics/touchSignals.ts`) through
-- /api/analytics/touch as snapshots: when the page is hidden or closed, when the
-- player leaves the room, and a final one at the end (`finished`). Each board
-- session has a random `sid`; later snapshots overwrite the row, so a player who
-- quits mid-game (maybe right after a mis-tap) still counts. A reload mid-game
-- starts a new session (two rows for one match). Counts only: no device id,
-- nickname, IP or room.
--   turns / timeouts      my turns, and how many ran out of time
--   armed_timeouts        ran out while a card was lifted in "두 번 눌러 뒤집기" mode
--   later                 2nd/3rd flips of a turn (the only flips that can be 꽝)
--   quick_later           of those, flips < 600 ms after the previous card appeared
--   fails / quick_fails   꽝 among all later flips / among the quick ones
-- Mis-tap rate ≈ how much more often quick flips are 꽝 than slow ones on phones
-- (pointer = coarse) compared with desktops. `confirm` = the mode was on.
--
-- Run once in the Supabase SQL editor. Safe to re-run, and safe over the first
-- version of this file.

create table if not exists touch_signals (
  id bigserial primary key,
  game_id text not null,
  pointer text not null check (pointer in ('coarse', 'fine')),
  width text not null check (width in ('phone', 'tablet', 'desktop')),
  confirm boolean not null default false,
  flips int not null,
  later int not null,
  quick_later int not null,
  fails int not null,
  quick_fails int not null,
  created_at timestamptz not null default now()
);
alter table touch_signals add column if not exists sid uuid;
alter table touch_signals add column if not exists finished boolean not null default true;
alter table touch_signals add column if not exists turns int not null default 0;
alter table touch_signals add column if not exists timeouts int not null default 0;
alter table touch_signals add column if not exists armed_timeouts int not null default 0;
alter table touch_signals add column if not exists updated_at timestamptz not null default now();
create unique index if not exists touch_signals_sid_idx on touch_signals (sid);
create index if not exists touch_signals_game_idx on touch_signals (game_id, created_at);
alter table touch_signals enable row level security;
-- no policies: only the security-definer function below writes, only the SQL editor reads.

drop function if exists log_touch_signal(text, text, text, boolean, int, int, int, int, int);

create or replace function log_touch_signal(
  p_sid uuid,
  p_game_id text,
  p_pointer text,
  p_width text,
  p_confirm boolean,
  p_finished boolean,
  p_turns int,
  p_timeouts int,
  p_armed_timeouts int,
  p_flips int,
  p_later int,
  p_quick_later int,
  p_fails int,
  p_quick_fails int
) returns void as $$
begin
  if p_sid is null
     or p_game_id is null or p_game_id !~ '^[a-z0-9-]{1,48}$'
     or p_pointer not in ('coarse', 'fine')
     or p_width not in ('phone', 'tablet', 'desktop')
     or p_turns is null or p_turns < 0 or p_turns > 1000
     or p_timeouts is null or p_timeouts < 0 or p_timeouts > p_turns
     or p_armed_timeouts is null or p_armed_timeouts < 0 or p_armed_timeouts > p_timeouts
     or p_flips is null or p_flips < 0 or p_flips > 1000
     or p_later is null or p_later < 0 or p_later > p_flips
     or p_quick_later is null or p_quick_later < 0 or p_quick_later > p_later
     or p_fails is null or p_fails < 0 or p_fails > p_later
     or p_quick_fails is null or p_quick_fails < 0 or p_quick_fails > p_quick_later or p_quick_fails > p_fails then
    return;
  end if;
  insert into touch_signals (sid, game_id, pointer, width, confirm, finished, turns, timeouts, armed_timeouts, flips, later, quick_later, fails, quick_fails)
  values (p_sid, p_game_id, p_pointer, p_width, coalesce(p_confirm, false), coalesce(p_finished, false), p_turns, p_timeouts, p_armed_timeouts,
          p_flips, p_later, p_quick_later, p_fails, p_quick_fails)
  on conflict (sid) do update set
    confirm = excluded.confirm,
    finished = excluded.finished,
    turns = excluded.turns,
    timeouts = excluded.timeouts,
    armed_timeouts = excluded.armed_timeouts,
    flips = excluded.flips,
    later = excluded.later,
    quick_later = excluded.quick_later,
    fails = excluded.fails,
    quick_fails = excluded.quick_fails,
    updated_at = now()
  -- a finished row is final, and counts only grow within one session
  where not touch_signals.finished
    and excluded.turns >= touch_signals.turns
    and excluded.flips >= touch_signals.flips;
end;
$$ language plpgsql security definer set search_path = public;

revoke all on function log_touch_signal(uuid, text, text, text, boolean, boolean, int, int, int, int, int, int, int, int) from public;
grant execute on function log_touch_signal(uuid, text, text, text, boolean, boolean, int, int, int, int, int, int, int, int) to anon, authenticated;

-- Reading it (SQL editor):
--   select pointer, width, confirm, count(*) as sessions,
--          count(*) filter (where not finished) as left_early,
--          sum(turns) as turns,
--          round(100.0 * sum(timeouts) / nullif(sum(turns), 0), 1) as timeout_pct,
--          round(100.0 * sum(armed_timeouts) / nullif(sum(turns), 0), 1) as lifted_timeout_pct,
--          round(100.0 * sum(quick_fails) / nullif(sum(quick_later), 0), 1) as quick_fail_pct,
--          round(100.0 * sum(fails - quick_fails) / nullif(sum(later - quick_later), 0), 1) as slow_fail_pct,
--          sum(quick_later) as quick_flips
--   from touch_signals
--   where game_id = 'zodiac-clap' and created_at > now() - interval '30 days'
--   group by 1, 2, 3 order by 1, 2, 3;
