-- Apply this file alone from an authorized database-owner session.
begin;
set local lock_timeout = '3s';

do $$
begin
  if pg_catalog.to_regnamespace('hongmao_ai_private') is not null
      or exists (select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname in ('hongmao_ai_claim', 'hongmao_ai_complete')) then
    raise exception 'Legacy AI objects exist; stop and review separately';
  end if;
end;
$$;

-- Fresh names are deliberate. Duplicate objects abort rather than being adopted.
create role hongmao_v2_ai_owner nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role hongmao_v2_ai_runtime nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls connection limit 4;
grant hongmao_v2_ai_owner to current_user with admin true, inherit false, set true;
create schema hongmao_v2_ai_private authorization hongmao_v2_ai_owner;

-- New grants, to the V2 NOLOGIN owner only. No existing Auth ACL or RLS rule is removed.
grant usage on schema auth to hongmao_v2_ai_owner;
grant select (id, user_id, not_after) on auth.sessions to hongmao_v2_ai_owner;
grant select (id, banned_until) on auth.users to hongmao_v2_ai_owner;

set local role hongmao_v2_ai_owner;
revoke all on schema hongmao_v2_ai_private from public, anon, authenticated, service_role;

create table hongmao_v2_ai_private.manager_allowlist (
  user_id uuid primary key,
  enabled boolean not null default false
);

create table hongmao_v2_ai_private.admission_requests (
  session_id uuid not null,
  user_id uuid not null,
  request_id text not null check (request_id ~ '^[a-f0-9]{32}$'),
  admitted_at timestamptz not null,
  finished_at timestamptz,
  primary key (session_id, request_id)
);

alter table hongmao_v2_ai_private.manager_allowlist enable row level security;
alter table hongmao_v2_ai_private.admission_requests enable row level security;
revoke all on all tables in schema hongmao_v2_ai_private from public, anon, authenticated, service_role, hongmao_v2_ai_runtime;
create unique index hongmao_v2_ai_one_active
  on hongmao_v2_ai_private.admission_requests(session_id) where finished_at is null;
create index hongmao_v2_ai_admission_window
  on hongmao_v2_ai_private.admission_requests(session_id, admitted_at);

create function hongmao_v2_ai_private.claim(p_user uuid, p_session uuid, p_request text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  checked_at timestamptz;
begin
  if session_user <> 'hongmao_v2_ai_runtime' then return 'unauthorized'; end if;
  if not hongmao_v2_ai_private.runtime_isolated() then return 'isolation_failed'; end if;
  if p_request is null or p_request !~ '^[a-f0-9]{32}$' then return 'unauthorized'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('hongmao-v2-ai:' || p_session::text, 0));
  checked_at := pg_catalog.clock_timestamp();

  if not exists (
    select 1 from auth.sessions s
    join auth.users u on u.id = s.user_id
    join hongmao_v2_ai_private.manager_allowlist m on m.user_id = u.id and m.enabled
    where s.id = p_session and s.user_id = p_user
      and (s.not_after is null or s.not_after > checked_at)
      and (u.banned_until is null or u.banned_until <= checked_at)
  ) then return 'unauthorized'; end if;

  if exists (select 1 from hongmao_v2_ai_private.admission_requests where session_id = p_session and request_id = p_request)
    then return 'duplicate'; end if;
  if exists (select 1 from hongmao_v2_ai_private.admission_requests where session_id = p_session and finished_at is null)
    then return 'busy'; end if;
  if (select count(*) from hongmao_v2_ai_private.admission_requests
      where session_id = p_session and admitted_at > checked_at - interval '60 seconds') >= 6
    then return 'limited'; end if;

  insert into hongmao_v2_ai_private.admission_requests(session_id, user_id, request_id, admitted_at)
    values (p_session, p_user, p_request, checked_at);
  return 'accepted';
end;
$$;

create function hongmao_v2_ai_private.complete(p_user uuid, p_session uuid, p_request text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if session_user <> 'hongmao_v2_ai_runtime' then return false; end if;
  update hongmao_v2_ai_private.admission_requests
    set finished_at = pg_catalog.clock_timestamp()
    where session_id = p_session and user_id = p_user and request_id = p_request and finished_at is null;
  return found;
end;
$$;

-- Reject ambient PUBLIC access as well as direct grants/role memberships.
-- The same check runs on each claim, so permission drift disables the gateway.
create function hongmao_v2_ai_private.runtime_isolated()
returns boolean language sql stable set search_path = '' as $$
  select
    not exists (
      select 1 from pg_catalog.pg_auth_members
      where member = 'hongmao_v2_ai_runtime'::pg_catalog.regrole
    )
    and not exists (
      select 1 from pg_catalog.pg_roles
      where rolname = 'hongmao_v2_ai_runtime'
      and (rolsuper or rolcreaterole or rolcreatedb or rolreplication or rolbypassrls or rolinherit)
    )
    and not pg_catalog.has_database_privilege('hongmao_v2_ai_runtime', pg_catalog.current_database(), 'CREATE')
    and not exists (
      select 1 from pg_catalog.pg_namespace n
      where n.nspname not in ('pg_catalog', 'information_schema')
        and n.nspname !~ '^pg_(toast|temp)'
        and (
          pg_catalog.has_schema_privilege('hongmao_v2_ai_runtime', n.oid, 'CREATE')
          or (n.nspname = 'auth' and pg_catalog.has_schema_privilege('hongmao_v2_ai_runtime', n.oid, 'USAGE'))
        )
    )
    and not exists (
      select 1 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname not in ('pg_catalog', 'information_schema')
        and n.nspname !~ '^pg_(toast|temp)'
        and pg_catalog.has_schema_privilege('hongmao_v2_ai_runtime', n.oid, 'USAGE')
        and case
          when c.relkind = 'S' then pg_catalog.has_sequence_privilege('hongmao_v2_ai_runtime', c.oid, 'USAGE,SELECT,UPDATE')
          when c.relkind in ('r','p','v','m','f') then
            pg_catalog.has_table_privilege('hongmao_v2_ai_runtime', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
            or pg_catalog.has_any_column_privilege('hongmao_v2_ai_runtime', c.oid, 'SELECT,INSERT,UPDATE,REFERENCES')
          else false end
    )
    and not exists (
      select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname not in ('pg_catalog', 'information_schema')
        and n.nspname !~ '^pg_(toast|temp)'
        and pg_catalog.has_schema_privilege('hongmao_v2_ai_runtime', n.oid, 'USAGE')
        and pg_catalog.has_function_privilege('hongmao_v2_ai_runtime', p.oid, 'EXECUTE')
        and p.oid not in (
          'hongmao_v2_ai_private.claim(uuid,uuid,text)'::pg_catalog.regprocedure,
          'hongmao_v2_ai_private.complete(uuid,uuid,text)'::pg_catalog.regprocedure
        )
    );
$$;

revoke all on all functions in schema hongmao_v2_ai_private from public, anon, authenticated, service_role;
grant usage on schema hongmao_v2_ai_private to hongmao_v2_ai_runtime;
grant execute on function hongmao_v2_ai_private.claim(uuid, uuid, text) to hongmao_v2_ai_runtime;
grant execute on function hongmao_v2_ai_private.complete(uuid, uuid, text) to hongmao_v2_ai_runtime;

do $$
begin
  if not hongmao_v2_ai_private.runtime_isolated() then
    raise exception 'V2 runtime has inherited or direct access outside its approved boundary; migration rolled back';
  end if;
end;
$$;
reset role;
-- Preserve administrative ability to manage only the two new roles while
-- disabling implicit inheritance and SET ROLE outside an explicit admin task.
grant hongmao_v2_ai_owner to current_user with admin true, inherit false, set false;
grant hongmao_v2_ai_runtime to current_user with admin true, inherit false, set false;
commit;
