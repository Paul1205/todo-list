-- Checks what ../schema.sql promises: each user can read and save only their own list, saves
-- are refused when another device saved first, signed-out visitors get nothing, and realtime is on.
-- Each check raises an error (stopping the run) if it fails, and prints "ok: ..." if it passes.
set client_min_messages = notice;
insert into auth.users values ('11111111-1111-1111-1111-111111111111'), ('22222222-2222-2222-2222-222222222222'), ('33333333-3333-3333-3333-333333333333');
\set A '11111111-1111-1111-1111-111111111111'
\set B '22222222-2222-2222-2222-222222222222'
create function pg_temp.expect(ok boolean, what text) returns void language plpgsql as $$
begin if not coalesce(ok,false) then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;

-- User A
set role authenticated; select set_config('request.jwt.claim.sub', :'A', false);
select pg_temp.expect(public.save_todo_list(0, '[{"id":"1","text":"a","status":"Active"}]') = 1, 'A creates list at revision 1');
select pg_temp.expect(public.save_todo_list(0, '[]') is null, 'creating again is a conflict');
select pg_temp.expect(public.save_todo_list(1, '[{"id":"1","text":"b","status":"Active"}]') = 2, 'A saves at revision 1 -> 2');
select pg_temp.expect(public.save_todo_list(1, '[]') is null, 'stale revision is a conflict');
select pg_temp.expect((select todos->0->>'text' from public.todo_lists) = 'b', 'A reads own list');
select pg_temp.expect((select count(*) from public.todo_lists) = 1, 'A sees one row');
do $$ begin perform public.save_todo_list(2, '{"not":"array"}'); raise exception 'no error'; exception when check_violation then raise notice 'ok: non-array rejected'; end $$;
do $$ begin delete from public.todo_lists; raise exception 'no error'; exception when insufficient_privilege then raise notice 'ok: A cannot delete'; end $$;
do $$ begin update public.todo_lists set revision = 1; raise exception 'no error'; exception when insufficient_privilege then raise notice 'ok: A cannot write the row directly, skipping the revision check'; end $$;

-- User B
select set_config('request.jwt.claim.sub', :'B', false);
select pg_temp.expect((select count(*) from public.todo_lists) = 0, 'B cannot see A''s list');
do $$ begin update public.todo_lists set todos = '[]' where user_id = '11111111-1111-1111-1111-111111111111'; raise exception 'no error';
  exception when insufficient_privilege then raise notice 'ok: B cannot update A''s list'; end $$;
select pg_temp.expect(public.save_todo_list(2, '[]') is null, 'B cannot save over A''s revision');
do $$ begin insert into public.todo_lists (user_id, todos) values ('11111111-1111-1111-1111-111111111111', '[]'); raise exception 'no error';
  exception when insufficient_privilege then raise notice 'ok: B cannot insert as A'; end $$;
do $$ begin insert into public.todo_lists (user_id, todos) values ('99999999-9999-9999-9999-999999999999', '[]'); raise exception 'no error';
  exception when insufficient_privilege then raise notice 'ok: B cannot insert for someone else'; end $$;
select pg_temp.expect(public.save_todo_list(0, '[]') = 1, 'B creates own list');
reset role;
select pg_temp.expect((select todos->0->>'text' from public.todo_lists where user_id = :'A') = 'b', 'A''s list untouched by B');

-- Signed out (anon)
set role anon; select set_config('request.jwt.claim.sub', '', false);
do $$ begin perform count(*) from public.todo_lists; raise exception 'no error'; exception when insufficient_privilege then raise notice 'ok: anon cannot read'; end $$;
do $$ begin perform public.save_todo_list(0, '[]'); raise exception 'no error'; exception when insufficient_privilege then raise notice 'ok: anon cannot call save'; end $$;
reset role;
-- Signed-in role without a user id
set role authenticated;
do $$ begin perform public.save_todo_list(0, '[]'); raise exception 'no error'; exception when insufficient_privilege then raise notice 'ok: no user id rejected'; end $$;
reset role;
select pg_temp.expect((select count(*) from pg_publication_tables where pubname='supabase_realtime' and tablename='todo_lists') = 1, 'in realtime publication');
-- Deleting a user deletes their list
delete from auth.users where id = :'B';
select pg_temp.expect((select count(*) from public.todo_lists) = 1, 'list removed with its user');

-- Deleting your own account
set role anon;
do $$ begin perform public.delete_my_account(); raise exception 'no error'; exception when insufficient_privilege then raise notice 'ok: anon cannot delete an account'; end $$;
set role authenticated; select set_config('request.jwt.claim.sub', '', false);
do $$ begin perform public.delete_my_account(); raise exception 'no error'; exception when insufficient_privilege then raise notice 'ok: no user id, nothing deleted'; end $$;
select set_config('request.jwt.claim.sub', :'A', false);
select public.delete_my_account();
reset role;
select pg_temp.expect((select count(*) from auth.users where id = :'A') = 0, 'A deleted their own account');
select pg_temp.expect((select count(*) from public.todo_lists where user_id = :'A') = 0, 'and their list with it');
select pg_temp.expect((select count(*) from auth.users) >= 1, 'other users untouched');
-- A device still holding A's session cannot bring the list back
set role authenticated;
do $$ begin perform public.save_todo_list(0, '[]'); raise exception 'no error';
  exception when insufficient_privilege then raise notice 'ok: a deleted account cannot save'; end $$;
reset role;
