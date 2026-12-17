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

-- Push subscriptions
\set E1 'https://push.example/one'
set role authenticated; select set_config('request.jwt.claim.sub', :'A', false);
select public.save_push_subscription(:'E1', 'key', 'secret', 'Europe/Berlin');
select public.save_push_subscription(:'E1', 'key2', 'secret2', 'America/New_York'); -- again: updates
do $$ begin perform count(*) from public.push_subscriptions; raise exception 'no error'; exception when insufficient_privilege then raise notice 'ok: users cannot read subscriptions'; end $$;
do $$ begin perform public.save_push_subscription('https://push.example/two', 'k', 's', 'Mars/Olympus'); raise exception 'no error';
  exception when invalid_parameter_value then raise notice 'ok: unknown time zone rejected'; end $$;
do $$ begin perform public.save_push_subscription('http://push.example/two', 'k', 's', 'UTC'); raise exception 'no error';
  exception when check_violation then raise notice 'ok: endpoint must be https'; end $$;
do $$ begin perform * from public.reminder_runner; raise exception 'no error'; exception when insufficient_privilege then raise notice 'ok: users cannot read the scheduler secret'; end $$;
reset role;
select pg_temp.expect((select count(*) from public.push_subscriptions where user_id = :'A' and time_zone = 'America/New_York' and p256dh = 'key2') = 1, 'A saves a subscription, and saving again updates it');
select pg_temp.expect((select count(*) from public.reminder_runner where secret is not null) = 1, 'the scheduler has a secret');
update public.push_subscriptions set sent = '{x}', last_digest = '2026-12-15';
insert into auth.users values ('44444444-4444-4444-4444-444444444444');
set role authenticated; select set_config('request.jwt.claim.sub', '44444444-4444-4444-4444-444444444444', false);
select public.delete_push_subscription(:'E1');
reset role;
select pg_temp.expect((select user_id from public.push_subscriptions where endpoint = :'E1') = :'A', 'another user cannot delete A''s subscription');
set role authenticated;
select public.save_push_subscription(:'E1', 'k', 's', 'UTC');
reset role;
select pg_temp.expect((select user_id = '44444444-4444-4444-4444-444444444444' and sent = '{}' and last_digest is null from public.push_subscriptions where endpoint = :'E1'),
	'a browser moving to another account starts afresh');
set role authenticated;
select public.delete_push_subscription(:'E1');
reset role;
select pg_temp.expect((select count(*) from public.push_subscriptions) = 0, 'the owner deletes their subscription');
set role authenticated; select set_config('request.jwt.claim.sub', :'A', false);
select public.save_push_subscription('https://push.example/' || n, 'k', 's', 'UTC') from generate_series(1, 22) n;
reset role;
select pg_temp.expect((select count(*) from public.push_subscriptions where user_id = :'A') = 20, 'at most 20 devices each');
set role anon;
do $$ begin perform public.save_push_subscription('https://push.example/x', 'k', 's', 'UTC'); raise exception 'no error';
  exception when insufficient_privilege then raise notice 'ok: anon cannot subscribe'; end $$;
reset role;

-- Calendar feed
set role authenticated; select set_config('request.jwt.claim.sub', :'A', false);
select pg_temp.expect(public.calendar_feed('get') is null, 'no calendar link until asked for');
select public.calendar_feed('new') as first_feed \gset
select pg_temp.expect(public.calendar_feed('get') = :'first_feed', 'the link stays the same when read again');
select public.calendar_feed('new') as second_feed \gset
select pg_temp.expect(:'second_feed' <> :'first_feed', 'a new link replaces the old one');
do $$ begin perform * from public.calendar_feeds; raise exception 'no error'; exception when insufficient_privilege then raise notice 'ok: users cannot read the feed table'; end $$;
do $$ begin perform public.calendar_feed('steal'); raise exception 'no error'; exception when invalid_parameter_value then raise notice 'ok: unknown feed action rejected'; end $$;
select set_config('request.jwt.claim.sub', '44444444-4444-4444-4444-444444444444', false);
select pg_temp.expect(public.calendar_feed('get') is null, 'another user does not see A''s link');
select public.calendar_feed('off');
reset role;
select pg_temp.expect((select count(*) from public.calendar_feeds where user_id = :'A') = 1, 'another user cannot turn A''s link off');
set role authenticated; select set_config('request.jwt.claim.sub', :'A', false);
select pg_temp.expect(public.calendar_feed('off') is null and public.calendar_feed('get') is null, 'A turns their link off');
select public.calendar_feed('new');
reset role;
set role anon;
do $$ begin perform public.calendar_feed('get'); raise exception 'no error'; exception when insufficient_privilege then raise notice 'ok: anon has no calendar link'; end $$;
reset role;

-- Earlier versions of a list
insert into auth.users values ('55555555-5555-5555-5555-555555555555');
\set C '55555555-5555-5555-5555-555555555555'
set role authenticated; select set_config('request.jwt.claim.sub', :'C', false);
select public.save_todo_list(0, '[{"id":"1","text":"one","status":"Active"},{"id":"2","text":"two","status":"Active"},{"id":"3","text":"three","status":"Active"},{"id":"4","text":"four","status":"Active"}]');
select pg_temp.expect((select count(*) from public.todo_list_versions) = 0, 'a new list keeps no earlier version');
select public.save_todo_list(1, '[{"id":"1","text":"one!","status":"Active"},{"id":"2","text":"two","status":"Active"},{"id":"3","text":"three","status":"Active"},{"id":"4","text":"four","status":"Active"}]');
select pg_temp.expect((select count(*) from public.todo_list_versions) = 1, 'the first change keeps the list as it was');
select pg_temp.expect((select todos->0->>'text' = 'one' and todo_count = 4 from public.todo_list_versions), 'the version is the list before the change');
select public.save_todo_list(2, '[{"id":"1","text":"one!!","status":"Active"},{"id":"2","text":"two","status":"Active"},{"id":"3","text":"three","status":"Active"},{"id":"4","text":"four","status":"Active"}]');
select pg_temp.expect((select count(*) from public.todo_list_versions) = 1, 'a small change soon after keeps no other version');
select public.save_todo_list(3, '[{"id":"1","text":"one!!","status":"Active"},{"id":"2","text":"two","status":"Active","deletedAt":"2026-12-17T10:00:00.000Z"},{"id":"3","text":"three","status":"Active","deletedAt":"2026-12-17T10:00:00.000Z"},{"id":"4","text":"four","status":"Active","deletedAt":"2026-12-17T10:00:00.000Z"}]');
select pg_temp.expect((select count(*) from public.todo_list_versions) = 2, 'deleting 3 todos keeps a version at once');
select pg_temp.expect((select todo_count from public.todo_list_versions order by id desc limit 1) = 4, 'counting only todos not deleted');
do $$ begin insert into public.todo_list_versions (user_id, todos, todo_count, saved_at) values ('55555555-5555-5555-5555-555555555555', '[]', 0, now()); raise exception 'no error';
  exception when insufficient_privilege then raise notice 'ok: users cannot write versions'; end $$;
do $$ begin delete from public.todo_list_versions; raise exception 'no error';
  exception when insufficient_privilege then raise notice 'ok: users cannot delete versions'; end $$;
select set_config('request.jwt.claim.sub', '44444444-4444-4444-4444-444444444444', false);
select pg_temp.expect((select count(*) from public.todo_list_versions) = 0, 'another user cannot read C''s versions');
reset role;
set role anon;
do $$ begin perform count(*) from public.todo_list_versions; raise exception 'no error'; exception when insufficient_privilege then raise notice 'ok: anon cannot read versions'; end $$;
reset role;
-- At most 30, and none older than 60 days
insert into public.todo_list_versions (user_id, todos, todo_count, saved_at, kept_at)
select :'C', '[]', 0, now() - n * interval '1 hour', now() - n * interval '1 hour' from generate_series(1, 40) n;
insert into public.todo_list_versions (user_id, todos, todo_count, saved_at, kept_at) values (:'C', '[]', 0, now() - interval '61 days', now() - interval '61 days');
update public.todo_list_versions set kept_at = now() - interval '11 minutes' where kept_at > now() - interval '11 minutes';
set role authenticated; select set_config('request.jwt.claim.sub', :'C', false);
select public.save_todo_list(4, '[]');
reset role;
select pg_temp.expect((select count(*) from public.todo_list_versions where user_id = :'C') = 30, 'the newest 30 versions are kept');
select pg_temp.expect((select min(kept_at) > now() - interval '60 days' from public.todo_list_versions where user_id = :'C'), 'versions older than 60 days go');
delete from auth.users where id = :'C';
select pg_temp.expect((select count(*) from public.todo_list_versions where user_id = :'C') = 0, 'versions go with their user');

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
select pg_temp.expect((select count(*) from public.push_subscriptions where user_id = :'A') = 0, 'and their devices'' subscriptions');
select pg_temp.expect((select count(*) from public.calendar_feeds where user_id = :'A') = 0, 'and their calendar link');
select pg_temp.expect((select count(*) from auth.users) >= 1, 'other users untouched');
-- A device still holding A's session cannot bring the list back
set role authenticated;
do $$ begin perform public.save_todo_list(0, '[]'); raise exception 'no error';
  exception when insufficient_privilege then raise notice 'ok: a deleted account cannot save'; end $$;
reset role;
