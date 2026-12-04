-- Read only. Run after migration in V2 project fmaucoicgolaiwojdiiz, before any runtime LOGIN.
begin read only;
set local statement_timeout = '5s';

select c.relname, c.relrowsecurity as rls_enabled,
       exists (select 1 from pg_catalog.pg_policy p where p.polrelid = c.oid) as has_policy
from pg_catalog.pg_class c
where c.relnamespace = pg_catalog.to_regnamespace('hongmao_v2_ai_private')
  and c.relkind = 'r'
order by c.relname;

select rolname, rolcanlogin, rolinherit, rolbypassrls, rolcreatedb, rolcreaterole, rolreplication, rolsuper
from pg_catalog.pg_roles
where rolname in ('hongmao_v2_ai_owner', 'hongmao_v2_ai_runtime')
order by rolname;

select rolname, pg_catalog.has_schema_privilege(oid, 'hongmao_v2_ai_private', 'USAGE') as schema_usage
from pg_catalog.pg_roles
where rolname in ('anon', 'authenticated', 'service_role')
order by rolname;

select p.proname,
       pg_catalog.has_function_privilege('hongmao_v2_ai_runtime', p.oid, 'EXECUTE') as runtime_execute,
       pg_catalog.has_function_privilege('hongmao_v2_ai_owner', p.oid, 'EXECUTE') as owner_execute,
       exists (
         select 1 from pg_catalog.aclexplode(
           coalesce(p.proacl, pg_catalog.acldefault('f', p.proowner))
         ) a where a.grantee = 0 and a.privilege_type = 'EXECUTE'
       ) as public_execute
from pg_catalog.pg_proc p
where p.pronamespace = pg_catalog.to_regnamespace('hongmao_v2_ai_private')
order by p.proname;

rollback;
