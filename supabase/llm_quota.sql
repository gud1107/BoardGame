-- 🤖 무료 LLM 봇 일일 사용량 카운터 (2026-11-29).
-- Paste into Supabase Dashboard → SQL Editor → Run. Safe to re-run.
--
-- src/lib/llm/quota.ts counts LLM requests per provider per UTC day here, so
-- every Vercel instance shares one budget and the app stays under each free
-- plan's daily limit. Optional: without this table each instance keeps its
-- own memory counter and the providers' own 429s stop the rest.
-- RLS on with no policies — only the server's service-role key touches it.

create table if not exists llm_quota (
  day date not null,
  provider text not null,
  used integer not null default 0,
  primary key (day, provider)
);

alter table llm_quota enable row level security;
revoke all on llm_quota from anon, authenticated;

-- Takes one request from today's budget atomically. False once `p_limit` is reached.
create or replace function llm_quota_take(p_day date, p_provider text, p_limit integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_used integer;
begin
  insert into llm_quota (day, provider, used)
  values (p_day, p_provider, 0)
  on conflict (day, provider) do nothing;

  update llm_quota
     set used = used + 1
   where day = p_day and provider = p_provider and used < p_limit
  returning used into v_used;

  -- Old days are only history; keep a month for the admin to look at.
  delete from llm_quota where day < p_day - 31;

  return v_used is not null;
end;
$$;

revoke all on function llm_quota_take(date, text, integer) from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function llm_quota_take(date, text, integer) to service_role;
    grant select, insert, update, delete on llm_quota to service_role;
  end if;
end $$;
