-- Before running: disable only the V2 function, stop n8n test listening, set
-- runtime NOLOGIN and drain its existing sessions; archive V2 metadata if needed.
-- Run from the original authorized deployment account. No CASCADE.
begin;
set local lock_timeout = '3s';
grant hongmao_v2_ai_owner to current_user with admin true, inherit false, set true;
set local role hongmao_v2_ai_owner;
drop function hongmao_v2_ai_private.claim(uuid, uuid, text);
drop function hongmao_v2_ai_private.complete(uuid, uuid, text);
drop function hongmao_v2_ai_private.runtime_isolated();
drop table hongmao_v2_ai_private.admission_requests;
drop table hongmao_v2_ai_private.manager_allowlist;
drop schema hongmao_v2_ai_private;
reset role;

revoke select (id, user_id, not_after) on auth.sessions from hongmao_v2_ai_owner;
revoke select (id, banned_until) on auth.users from hongmao_v2_ai_owner;
revoke usage on schema auth from hongmao_v2_ai_owner;
drop role hongmao_v2_ai_runtime;
drop role hongmao_v2_ai_owner;
commit;
