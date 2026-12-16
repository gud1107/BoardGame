-- 🔒 보안 잠금 (2026-12-17).
-- Paste this whole file into Supabase Dashboard → SQL Editor → Run, AFTER the
-- matching site version is deployed. Safe to re-run. Parts whose table doesn't
-- exist are skipped. The editor may warn about "drop"/"delete": expected.
--
-- Access rules after it runs:
--   1. user_profiles — each player reads only their own row
--   2. active_rooms  — public rooms only, changed by the browser that opened them
--   3. chat_messages — history of one known channel at a time, via chat_recent()
--   4. visitor / event logging — called by the site's server only
--   5. visitor list — admin login only (admin_list_visitors)
--   6. device_sightings / daily_records / old logs — no browser access
--   7. avatars bucket — no new uploads
--   8. rate_limit_take — shared request limits for the site's API

-- ── 1. user_profiles: own row only; public boards go through their RPCs ──
do $$
begin
  if to_regclass('public.user_profiles') is null then return; end if;
  alter table public.user_profiles enable row level security;
  drop policy if exists "Public profiles are viewable by everyone" on public.user_profiles;
  drop policy if exists "Users can update own profile" on public.user_profiles;
  drop policy if exists "own user_profile" on public.user_profiles;
  create policy "own user_profile" on public.user_profiles for select to authenticated using (auth.uid() = id);
  revoke all on public.user_profiles from anon, authenticated;
  grant select on public.user_profiles to authenticated;

  -- Values that could only have come from a direct write.
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'user_profiles' and column_name = 'public_name') then
    update public.user_profiles set public_name = null
    where public_name is not null
      and (char_length(public_name) not between 2 and 12
           or public_name !~ '^[가-힣ㄱ-ㅎa-zA-Z0-9_ ]+$'
           or lower(public_name) in ('admin', 'administrator', '관리자', '운영자', '운영팀', 'gm')
           or public_name like '게이머\_%');
    update public.user_profiles set public_avatar_url = null
    where public_avatar_url is not null
      and public_avatar_url !~ '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/avatars/';
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'user_profiles' and column_name = 'public_portrait') then
    update public.user_profiles set public_portrait = null
    where public_portrait is not null
      and public_portrait !~ '^data:image/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$';
  end if;
end $$;

-- ── 2. active_rooms: only public rooms, changed only by whoever opened them ──
do $$
declare p record;
begin
  if to_regclass('public.active_rooms') is null then return; end if;
  alter table public.active_rooms add column if not exists is_public boolean not null default true;
  alter table public.active_rooms add column if not exists title text;
  alter table public.active_rooms add column if not exists owner_hash text;
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'active_rooms' loop
    execute format('drop policy %I on public.active_rooms', p.policyname);
  end loop;
  delete from public.active_rooms where not is_public or updated_at < now() - interval '10 minutes';
  alter table public.active_rooms enable row level security;
  create policy "read public active_rooms" on public.active_rooms for select to anon, authenticated using (is_public);
  revoke all on public.active_rooms from anon, authenticated;
  grant select (id, game_id, room_code, host_name, player_count, max_players, updated_at, is_public, title)
    on public.active_rooms to anon, authenticated;

  execute $f$
    create or replace function public.upsert_active_room(
      p_game_id text, p_room_code text, p_host_name text,
      p_player_count integer, p_max_players integer, p_title text, p_owner text
    ) returns void language plpgsql security definer set search_path = public as $b$
    declare
      v_hash text := encode(sha256(convert_to(coalesce(p_owner, ''), 'UTF8')), 'hex');
    begin
      if p_game_id is null or p_game_id !~ '^[a-z0-9-]{1,48}$'
         or p_room_code is null or p_room_code !~ '^[0-9]{4,8}$'
         or length(coalesce(p_owner, '')) < 32 then
        return;
      end if;
      delete from active_rooms where updated_at < now() - interval '10 minutes';
      -- One browser hosts a handful of rooms at most.
      if (select count(*) from active_rooms where owner_hash = v_hash) >= 5
         and not exists (select 1 from active_rooms where id = p_game_id || ':' || p_room_code and owner_hash = v_hash) then
        return;
      end if;
      insert into active_rooms as r (id, game_id, room_code, host_name, player_count, max_players, is_public, title, owner_hash, updated_at)
      values (p_game_id || ':' || p_room_code, p_game_id, p_room_code, left(p_host_name, 24),
              least(greatest(coalesce(p_player_count, 1), 1), 50), least(greatest(coalesce(p_max_players, 1), 1), 50),
              true, nullif(left(btrim(coalesce(p_title, '')), 30), ''), v_hash, now())
      on conflict (id) do update set
        host_name = excluded.host_name, player_count = excluded.player_count, max_players = excluded.max_players,
        is_public = true, title = excluded.title, owner_hash = excluded.owner_hash, updated_at = now()
      where r.owner_hash = excluded.owner_hash or r.updated_at < now() - interval '90 seconds';
    end $b$
  $f$;
  execute $f$
    create or replace function public.delete_active_room(p_game_id text, p_room_code text, p_owner text)
    returns void language sql security definer set search_path = public as $b$
      delete from active_rooms
      where id = p_game_id || ':' || p_room_code
        and owner_hash = encode(sha256(convert_to(coalesce(p_owner, ''), 'UTF8')), 'hex');
    $b$
  $f$;
  revoke all on function public.upsert_active_room(text, text, text, integer, integer, text, text) from public;
  revoke all on function public.delete_active_room(text, text, text) from public;
  grant execute on function public.upsert_active_room(text, text, text, integer, integer, text, text) to anon, authenticated;
  grant execute on function public.delete_active_room(text, text, text) to anon, authenticated;
end $$;

-- ── 3. chat_messages: history of one known channel at a time ──
do $$
declare p record;
begin
  if to_regclass('public.chat_messages') is null then return; end if;
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'chat_messages' loop
    execute format('drop policy %I on public.chat_messages', p.policyname);
  end loop;
  alter table public.chat_messages enable row level security;
  create policy "insert chat_messages" on public.chat_messages for insert to anon, authenticated
    with check (msg_type in ('USER', 'EMOJI'));
  revoke all on public.chat_messages from anon, authenticated;
  grant insert (id, channel, device_id, sender_name, body, msg_type, created_at) on public.chat_messages to anon, authenticated;

  execute $f$
    create or replace function public.guard_chat_message() returns trigger
    language plpgsql security definer set search_path = public as $b$
    begin
      if new.channel !~ '^(global:lobby|room:[a-z0-9-]{1,48}:[0-9]{4,8})$' then return null; end if;
      new.created_at := now();
      new.device_id := left(new.device_id, 64);
      new.sender_name := left(new.sender_name, 24);
      new.body := left(new.body, 300);
      -- A flood isn't kept in the history (live delivery doesn't use this table).
      if (select count(*) from chat_messages
          where channel = new.channel and created_at > now() - interval '10 seconds') >= 40 then
        return null;
      end if;
      return new;
    end $b$
  $f$;
  revoke all on function public.guard_chat_message() from public, anon, authenticated;
  drop trigger if exists chat_messages_guard on public.chat_messages;
  create trigger chat_messages_guard before insert on public.chat_messages
    for each row execute function public.guard_chat_message();

  -- Other people's device ids come back scrambled; the caller's own stays, so "my message" still works.
  execute $f$
    create or replace function public.chat_recent(p_channel text, p_device_id text)
    returns table (id uuid, channel text, device_id text, sender_name text, body text, msg_type text, created_at timestamptz)
    language sql stable security definer set search_path = public as $b$
      select m.id, m.channel,
             case when m.device_id = p_device_id then m.device_id else 'other-' || left(md5(m.device_id || m.channel), 12) end,
             m.sender_name, m.body, m.msg_type, m.created_at
      from chat_messages m
      where m.channel = p_channel and m.msg_type <> 'SYSTEM'
      order by m.created_at desc
      limit 30;
    $b$
  $f$;
  revoke all on function public.chat_recent(text, text) from public;
  grant execute on function public.chat_recent(text, text) to anon, authenticated;
end $$;

-- ── 4. Logging RPCs: the site's server only (it passes the real IP) ──
do $$
declare f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('log_game_event', 'record_visitor_visit', 'record_visitor_play', 'record_visitor_theme',
                        'increment_game_play', 'is_excluded_row', 'hash_ip')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- ── 5. Old password-gated visitor list ──
drop function if exists public.list_visitors(text);
drop table if exists public.visitor_admin_key;

-- ── 6. Unused tables that were open to everyone (rows are kept) ──
do $$
declare t text; p record;
begin
  foreach t in array array['device_sightings', 'daily_records', 'site_visit_log', 'game_play_log'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', p.policyname, t);
    end loop;
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- ── 7. Avatar uploads ended 2026-10-27: no new files, existing ones stay viewable ──
do $$
begin
  if to_regclass('storage.objects') is null then return; end if;
  drop policy if exists "owner write own avatar folder" on storage.objects;
  drop policy if exists "owner update own avatar folder" on storage.objects;
exception when insufficient_privilege then
  raise notice 'storage policies not changed: remove the avatars upload policies in Storage → Policies';
end $$;

-- ── 8. Shared request limits (src/lib/security/rateLimit.ts) ──
create table if not exists public.rate_limits (
  key text primary key,
  window_start timestamptz not null default now(),
  hits integer not null default 0
);
alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from anon, authenticated;
grant select, insert, update, delete on public.rate_limits to service_role;

create or replace function public.rate_limit_take(p_key text, p_window_sec integer, p_max integer)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_hits integer;
begin
  insert into rate_limits as r (key, window_start, hits) values (p_key, now(), 1)
  on conflict (key) do update set
    hits = case when r.window_start < now() - make_interval(secs => p_window_sec) then 1 else r.hits + 1 end,
    window_start = case when r.window_start < now() - make_interval(secs => p_window_sec) then now() else r.window_start end
  returning hits into v_hits;
  if random() < 0.02 then
    delete from rate_limits where window_start < now() - interval '1 day';
  end if;
  return v_hits <= p_max;
end $$;
revoke all on function public.rate_limit_take(text, integer, integer) from public, anon, authenticated;
grant execute on function public.rate_limit_take(text, integer, integer) to service_role;

-- ── Check: every row should say ok ──
select what, case when bad then '❌ still open' else 'ok' end as result from (
  select 'user_profiles hidden from guests' as what,
         coalesce(has_table_privilege('anon', to_regclass('public.user_profiles'), 'select'), false) as bad
  union all select 'chat_messages not listable', coalesce(has_table_privilege('anon', to_regclass('public.chat_messages'), 'select'), false)
  union all select 'active_rooms not writable', coalesce(has_table_privilege('anon', to_regclass('public.active_rooms'), 'insert,update,delete'), false)
  union all select 'list_visitors removed', to_regprocedure('public.list_visitors(text)') is not null
) c;
