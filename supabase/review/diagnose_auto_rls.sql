-- Read-only catalog query for V2 project fmaucoicgolaiwojdiiz.
-- Returns one row even if the exact zero-argument routine is missing.
with target as (
  select p.*, l.lanname
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  join pg_catalog.pg_language l on l.oid = p.prolang
  where n.nspname = 'public' and p.proname = 'rls_auto_enable' and p.pronargs = 0
)
select
  current_user as diagnostic_role,
  p.oid is not null as found,
  p.oid,
  p.prokind as routine_kind,
  p.prorettype::pg_catalog.regtype::text as return_type,
  p.lanname as language,
  pg_catalog.pg_get_userbyid(p.proowner) as function_owner,
  p.prosecdef as security_definer,
  p.proacl as stored_acl,
  p.proacl is null and p.oid is not null as acl_uses_postgres_default,
  coalesce((select jsonb_agg(jsonb_build_object(
      'grantee', case when a.grantee = 0 then 'PUBLIC' else pg_catalog.pg_get_userbyid(a.grantee) end,
      'grantor', pg_catalog.pg_get_userbyid(a.grantor),
      'privilege', a.privilege_type, 'grantable', a.is_grantable)
      order by a.grantee, a.grantor, a.privilege_type)
    from pg_catalog.aclexplode(coalesce(p.proacl, pg_catalog.acldefault('f', p.proowner))) a), '[]'::jsonb) as acl_entries,
  coalesce((select jsonb_agg(jsonb_build_object(
      'role', r.rolname,
      'schema_usage', pg_catalog.has_schema_privilege(r.oid, p.pronamespace, 'USAGE'),
      'execute', pg_catalog.has_function_privilege(r.oid, p.oid, 'EXECUTE'),
      'can_grant_execute', pg_catalog.has_function_privilege(r.oid, p.oid, 'EXECUTE WITH GRANT OPTION'))
      order by r.rolname)
    from pg_catalog.pg_roles r
    where p.oid is not null and (r.rolname in (current_user, 'anon', 'authenticated', 'service_role')
      or r.oid = p.proowner)), '[]'::jsonb) as selected_roles,
  coalesce((select jsonb_agg(jsonb_build_object(
      'name', e.evtname, 'owner', pg_catalog.pg_get_userbyid(e.evtowner),
      'event', e.evtevent, 'enabled', e.evtenabled, 'tags', e.evttags,
      'dependency_type', d.deptype) order by e.evtname)
    from pg_catalog.pg_event_trigger e
    left join pg_catalog.pg_depend d
      on d.classid = 'pg_catalog.pg_event_trigger'::pg_catalog.regclass and d.objid = e.oid
      and d.refclassid = 'pg_catalog.pg_proc'::pg_catalog.regclass and d.refobjid = p.oid
      and d.objsubid = 0 and d.refobjsubid = 0
    where e.evtfoid = p.oid), '[]'::jsonb) as event_triggers,
  coalesce((select jsonb_agg(e.extname order by e.extname)
    from pg_catalog.pg_depend d
    join pg_catalog.pg_extension e on e.oid = d.refobjid
    where d.classid = 'pg_catalog.pg_proc'::pg_catalog.regclass and d.objid = p.oid
      and d.refclassid = 'pg_catalog.pg_extension'::pg_catalog.regclass and d.deptype = 'e'),
    '[]'::jsonb) as owning_extensions
from (values (1)) as report(row_id)
left join target p on true;
