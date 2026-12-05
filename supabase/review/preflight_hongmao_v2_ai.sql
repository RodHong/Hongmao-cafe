-- Read-only catalog query for V2 project fmaucoicgolaiwojdiiz.
-- Run as the proposed deployer. One result row contains all four checks.
with conflicts as (
select 'schema' as kind, nspname as object_name from pg_catalog.pg_namespace
where nspname in ('hongmao_v2_ai_private', 'hongmao_ai_private')
union all
select 'role', rolname from pg_catalog.pg_roles
where rolname in ('hongmao_v2_ai_owner', 'hongmao_v2_ai_runtime')
union all
select 'legacy RPC', n.nspname || '.' || p.proname from pg_catalog.pg_proc p
join pg_catalog.pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in ('hongmao_ai_claim', 'hongmao_ai_complete')
union all
select 'database-wide PUBLIC CREATE', d.datname from pg_catalog.pg_database d
where d.datname = current_database() and exists (
  select 1 from pg_catalog.aclexplode(coalesce(d.datacl, pg_catalog.acldefault('d', d.datdba))) a
  where a.grantee = 0 and a.privilege_type = 'CREATE'
)
), required(name, column_name) as (
  values ('sessions','id'), ('sessions','user_id'), ('sessions','not_after'),
         ('users','id'), ('users','banned_until')
), auth_columns as (
select required.name, required.column_name, a.attnum is not null as column_exists,
       coalesce(pg_catalog.has_column_privilege(current_user, c.oid, a.attnum, 'SELECT'), false) as can_read
from required
left join pg_catalog.pg_class c on c.oid = pg_catalog.to_regclass('auth.' || required.name)
left join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attname = required.column_name and not a.attisdropped
), deployer_checks as (
select current_setting('server_version_num')::int >= 160000 as supported_role_grants, current_user as deployer, r.rolsuper or r.rolcreaterole as can_create_roles,
       pg_catalog.has_database_privilege(current_user, current_database(), 'CREATE') as can_create_schema,
       coalesce(pg_catalog.has_schema_privilege(current_user, pg_catalog.to_regnamespace('auth'), 'USAGE'), false) as can_use_auth,
       case when pg_catalog.to_regclass('auth.sessions') is null or pg_catalog.to_regclass('auth.users') is null then false
            else not pg_catalog.row_security_active(pg_catalog.to_regclass('auth.sessions'))
             and not pg_catalog.row_security_active(pg_catalog.to_regclass('auth.users'))
       end as existing_auth_visibility
from pg_catalog.pg_roles r where r.rolname = current_user
), app_schemas as (
  select n.*, exists (
    select 1 from pg_catalog.aclexplode(coalesce(n.nspacl, pg_catalog.acldefault('n', n.nspowner))) a
    where a.grantee = 0 and a.privilege_type = 'USAGE'
  ) as public_usage
  from pg_catalog.pg_namespace n
  where n.nspname not in ('pg_catalog', 'information_schema')
    and n.nspname !~ '^pg_(toast|temp)'
), public_blockers as (
-- A fresh NOINHERIT role still receives PUBLIC privileges.
select 'schema CREATE' as kind, n.nspname::text as object_name, a.privilege_type
from app_schemas n cross join lateral pg_catalog.aclexplode(coalesce(n.nspacl, pg_catalog.acldefault('n',n.nspowner))) a
where a.grantee=0 and a.privilege_type='CREATE'
union all
select 'Auth schema USAGE', nspname::text, 'USAGE' from app_schemas where nspname='auth' and public_usage
union all
select 'relation', n.nspname || '.' || c.relname, a.privilege_type
from app_schemas n join pg_catalog.pg_class c on c.relnamespace=n.oid
cross join lateral pg_catalog.aclexplode(coalesce(c.relacl, pg_catalog.acldefault(case when c.relkind='S' then 's'::"char" else 'r'::"char" end,c.relowner))) a
where n.public_usage and a.grantee=0 and c.relkind in ('r','p','v','m','f','S')
union all
select 'column', n.nspname || '.' || c.relname || '.' || col.attname, a.privilege_type
from app_schemas n join pg_catalog.pg_class c on c.relnamespace=n.oid
join pg_catalog.pg_attribute col on col.attrelid=c.oid and col.attnum>0 and not col.attisdropped
cross join lateral pg_catalog.aclexplode(col.attacl) a
where n.public_usage and a.grantee=0
union all
select 'routine', n.nspname || '.' || p.proname || '(' || pg_catalog.pg_get_function_identity_arguments(p.oid) || ')', a.privilege_type
from app_schemas n join pg_catalog.pg_proc p on p.pronamespace=n.oid
cross join lateral pg_catalog.aclexplode(coalesce(p.proacl, pg_catalog.acldefault('f',p.proowner))) a
where n.public_usage and a.grantee=0
)
select
  coalesce((select jsonb_agg(to_jsonb(c) order by c.kind, c.object_name)
    from conflicts c), '[]'::jsonb) as conflicts,
  coalesce((select jsonb_agg(to_jsonb(a) order by a.name, a.column_name)
    from auth_columns a), '[]'::jsonb) as auth_columns,
  (select to_jsonb(d) from deployer_checks d) as deployer_checks,
  coalesce((select jsonb_agg(to_jsonb(b) order by b.kind, b.object_name, b.privilege_type)
    from public_blockers b), '[]'::jsonb) as public_blockers;
