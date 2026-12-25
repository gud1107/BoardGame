-- touch_signals — mis-tap proxy, one row per finished match per device.
--
-- Sent by the game board at the end of a match (`src/lib/analytics/touchSignals.ts`)
-- through /api/analytics/touch. Counts only: no device id, nickname, IP or room.
--   later        2nd/3rd flips of a turn (the only flips that can be 꽝)
--   quick_later  of those, flips made < 600 ms after the previous card appeared
--                (too fast to have read it — a mis-tap or a blind guess)
--   fails / quick_fails   꽝 among all later flips / among the quick ones
-- If quick flips fail far more often than slow ones on phones (pointer = coarse)
-- but not on desktops, that gap is the mis-tap rate. `confirm` = the
-- "두 번 눌러 뒤집기" mode was on.
--
-- Run once in the Supabase SQL editor. Safe to re-run.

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
create index if not exists touch_signals_game_idx on touch_signals (game_id, created_at);
alter table touch_signals enable row level security;
-- no policies: only the security-definer function below writes, only the SQL editor reads.

create or replace function log_touch_signal(
  p_game_id text,
  p_pointer text,
  p_width text,
  p_confirm boolean,
  p_flips int,
  p_later int,
  p_quick_later int,
  p_fails int,
  p_quick_fails int
) returns void as $$
begin
  if p_game_id is null or p_game_id !~ '^[a-z0-9-]{1,48}$'
     or p_pointer not in ('coarse', 'fine')
     or p_width not in ('phone', 'tablet', 'desktop')
     or p_flips is null or p_flips < 0 or p_flips > 1000
     or p_later is null or p_later < 0 or p_later > p_flips
     or p_quick_later is null or p_quick_later < 0 or p_quick_later > p_later
     or p_fails is null or p_fails < 0 or p_fails > p_later
     or p_quick_fails is null or p_quick_fails < 0 or p_quick_fails > p_quick_later or p_quick_fails > p_fails then
    return;
  end if;
  insert into touch_signals (game_id, pointer, width, confirm, flips, later, quick_later, fails, quick_fails)
  values (p_game_id, p_pointer, p_width, coalesce(p_confirm, false), p_flips, p_later, p_quick_later, p_fails, p_quick_fails);
end;
$$ language plpgsql security definer set search_path = public;

revoke all on function log_touch_signal(text, text, text, boolean, int, int, int, int, int) from public;
grant execute on function log_touch_signal(text, text, text, boolean, int, int, int, int, int) to anon, authenticated;

-- Reading it (SQL editor):
--   select pointer, width, confirm, count(*) as matches,
--          sum(quick_later) as quick, sum(quick_fails) as quick_fails,
--          round(100.0 * sum(quick_fails) / nullif(sum(quick_later), 0), 1) as quick_fail_pct,
--          sum(later - quick_later) as slow, sum(fails - quick_fails) as slow_fails,
--          round(100.0 * sum(fails - quick_fails) / nullif(sum(later - quick_later), 0), 1) as slow_fail_pct
--   from touch_signals
--   where game_id = 'zodiac-clap' and created_at > now() - interval '30 days'
--   group by 1, 2, 3 order by 1, 2, 3;
