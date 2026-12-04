-- Isolated infrastructure metadata. No operation reads or writes business data.
create schema if not exists hongmao_ai_private;
revoke all on schema hongmao_ai_private from public, anon, authenticated;

create table hongmao_ai_private.requests (
  session_id uuid not null,
  user_id uuid not null,
  request_id text not null check (request_id ~ '^[a-f0-9]{32}$'),
  admitted_at timestamptz not null,
  finished_at timestamptz,
  primary key (session_id, request_id)
);

alter table hongmao_ai_private.requests enable row level security;
revoke all on hongmao_ai_private.requests from public, anon, authenticated;
create unique index hongmao_ai_one_active
  on hongmao_ai_private.requests(session_id) where finished_at is null;
create index hongmao_ai_admission_window
  on hongmao_ai_private.requests(session_id, admitted_at);

create function public.hongmao_ai_claim(p_user uuid, p_session uuid, p_request text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  checked_at timestamptz;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('hongmao-ai:' || p_session::text, 0));
  checked_at := pg_catalog.clock_timestamp();

  if not exists (
    select 1 from auth.sessions s
    join auth.users u on u.id = s.user_id
    where s.id = p_session and s.user_id = p_user
      and (s.not_after is null or s.not_after > checked_at)
      and (u.banned_until is null or u.banned_until <= checked_at)
      and u.raw_app_meta_data ->> 'hongmao_role' = 'manager'
  ) then return 'unauthorized'; end if;

  if exists (select 1 from hongmao_ai_private.requests where session_id = p_session and request_id = p_request)
    then return 'duplicate'; end if;
  if exists (select 1 from hongmao_ai_private.requests where session_id = p_session and finished_at is null)
    then return 'busy'; end if;
  if (select count(*) from hongmao_ai_private.requests
      where session_id = p_session and admitted_at > checked_at - interval '60 seconds') >= 6
    then return 'limited'; end if;

  insert into hongmao_ai_private.requests(session_id, user_id, request_id, admitted_at)
    values (p_session, p_user, p_request, checked_at);
  return 'accepted';
end;
$$;

create function public.hongmao_ai_complete(p_user uuid, p_session uuid, p_request text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update hongmao_ai_private.requests
    set finished_at = pg_catalog.clock_timestamp()
    where session_id = p_session and user_id = p_user and request_id = p_request and finished_at is null;
  return found;
end;
$$;

revoke all on function public.hongmao_ai_claim(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.hongmao_ai_complete(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.hongmao_ai_claim(uuid, uuid, text) to service_role;
grant execute on function public.hongmao_ai_complete(uuid, uuid, text) to service_role;
