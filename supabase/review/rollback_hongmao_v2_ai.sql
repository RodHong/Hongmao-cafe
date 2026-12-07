-- Before running: disable only the V2 function, stop n8n test listening, set
-- runtime NOLOGIN and drain its existing sessions; archive V2 metadata if needed.
-- Run from the original authorized deployment account. No CASCADE.
begin;
set local lock_timeout = '3s';
grant hongmao_v2_ai_owner to current_user with admin false, inherit false, set true granted by current_user;
set local role hongmao_v2_ai_owner;
drop function hongmao_v2_ai_private.claim(uuid, uuid, text);
drop function hongmao_v2_ai_private.complete(uuid, uuid, text);
drop function hongmao_v2_ai_private.runtime_isolated();
drop table hongmao_v2_ai_private.admission_requests;
drop table hongmao_v2_ai_private.manager_allowlist;
-- Let the original deployer resolve and drop its own Auth predicate. The
-- grant disappears with the schema or rolls back with the transaction.
do $$
declare
  verifier_owner name;
begin
  select r.rolname into strict verifier_owner
  from pg_catalog.pg_proc p join pg_catalog.pg_roles r on r.oid = p.proowner
  where p.oid = 'hongmao_v2_ai_private.active_auth_session(uuid,uuid)'::pg_catalog.regprocedure;
  execute pg_catalog.format('grant usage on schema hongmao_v2_ai_private to %I', verifier_owner);
end;
$$;
reset role;
drop function hongmao_v2_ai_private.active_auth_session(uuid, uuid);
set local role hongmao_v2_ai_owner;
drop schema hongmao_v2_ai_private;
reset role;
drop role hongmao_v2_ai_runtime;
drop role hongmao_v2_ai_owner;
commit;
