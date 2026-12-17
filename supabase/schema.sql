-- Sets up a Supabase project for the to-do list's sync.
-- Run it once in the Supabase dashboard: SQL Editor → New query → paste this file → Run.
-- Running it again is safe: it only (re)creates what is missing or changed.

-- One row per user: their whole list, as the app saves it, with a revision number that goes up
-- by one on every save. The app saves only if the revision is still the one it last read, so two
-- devices saving at once cannot overwrite each other: the second one merges and tries again.
create table if not exists public.todo_lists (
	user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
	todos jsonb not null default '[]'::jsonb,
	revision bigint not null default 1,
	updated_at timestamptz not null default now(),
	constraint todo_lists_todos_is_array check (jsonb_typeof(todos) = 'array'),
	-- Same cap as a backup file: keeps one account from filling the database.
	constraint todo_lists_todos_size check (pg_column_size(todos) <= 5242880),
	constraint todo_lists_revision_positive check (revision > 0)
);

-- Row level security: the anon key in the app is public, so these rules are what keep each
-- user's list private. Without them anyone could read every list.
alter table public.todo_lists enable row level security;

drop policy if exists "Users can read their own list" on public.todo_lists;
create policy "Users can read their own list" on public.todo_lists
	for select to authenticated
	using ((select auth.uid()) = user_id);

-- Lists are written only through save_todo_list below, which checks the revision; writing the row
-- directly could skip that check (or set the revision back) and break sync on the user's other
-- devices. So signed-in users may only read, and only their own row. Signed-out visitors get
-- nothing. (The drops undo direct-write policies, should a project have them.)
drop policy if exists "Users can create their own list" on public.todo_lists;
drop policy if exists "Users can update their own list" on public.todo_lists;
revoke all on table public.todo_lists from anon, authenticated;
grant select on table public.todo_lists to authenticated;

-- Saves the signed-in user's list if their row is still at expected_revision (0: no row yet).
-- Returns the new revision, or null if another device saved first.
-- It runs with its owner's rights (security definer), since users cannot write the table
-- themselves; every statement is limited to auth.uid()'s own row, and search_path is empty so
-- nothing can be swapped in under it.
create or replace function public.save_todo_list(expected_revision bigint, new_todos jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
	saved bigint;
begin
	if auth.uid() is null then
		raise exception 'not signed in' using errcode = '42501';
	end if;
	-- A device still signed in to an account deleted elsewhere: say so, rather than fail on the
	-- foreign key when it tries to create the list again.
	if not exists (select from auth.users where id = auth.uid()) then
		raise exception 'This account was deleted. Sign out on this device.' using errcode = '42501';
	end if;
	if expected_revision = 0 then
		insert into public.todo_lists (user_id, todos, revision)
		values (auth.uid(), new_todos, 1)
		on conflict (user_id) do nothing
		returning revision into saved;
	else
		update public.todo_lists
		set todos = new_todos, revision = revision + 1, updated_at = now()
		where user_id = auth.uid() and revision = expected_revision
		returning revision into saved;
	end if;
	return saved;
end;
$$;

revoke all on function public.save_todo_list(bigint, jsonb) from public, anon;
grant execute on function public.save_todo_list(bigint, jsonb) to authenticated;

-- Earlier versions of each list, so a mistake that reached every device (a wrong import, a
-- bulk delete noticed too late) can be undone from the app: Sync menu → Earlier versions. Each
-- save keeps the list as it was just before, at most once every 10 minutes, and always when the
-- save takes 3 or more todos out of the list. The newest 30 are kept, for up to 60 days. Users
-- read their own; only the trigger below writes them.
create table if not exists public.todo_list_versions (
	id bigint generated always as identity primary key,
	user_id uuid not null references auth.users (id) on delete cascade,
	todos jsonb not null,
	-- Todos in it, not counting those in Recently deleted: shown beside each version.
	todo_count integer not null,
	-- When this version of the list was saved.
	saved_at timestamptz not null,
	-- When it was replaced, and so kept here.
	kept_at timestamptz not null default now()
);
create index if not exists todo_list_versions_user_id on public.todo_list_versions (user_id, kept_at desc);
alter table public.todo_list_versions enable row level security;
drop policy if exists "Users can read their own versions" on public.todo_list_versions;
create policy "Users can read their own versions" on public.todo_list_versions
	for select to authenticated
	using ((select auth.uid()) = user_id);
revoke all on table public.todo_list_versions from anon, authenticated;
grant select on table public.todo_list_versions to authenticated;

-- Todos in a saved list, leaving out those in Recently deleted.
create or replace function public.live_todo_count(todos jsonb)
returns integer
language sql
immutable
set search_path = ''
as $$
	-- Not an array is refused by the table's check, which runs after the trigger: count it as 0.
	select case when pg_catalog.jsonb_typeof(todos) = 'array' then (
		select count(*)::integer from pg_catalog.jsonb_array_elements(todos) as todo
		where pg_catalog.jsonb_typeof(todo) = 'object' and not (todo ? 'deletedAt')
	) else 0 end;
$$;

create or replace function public.keep_todo_list_version()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
	last_kept timestamptz;
	count_before integer;
begin
	if new.todos is not distinct from old.todos then
		return new;
	end if;
	select max(kept_at) into last_kept from public.todo_list_versions where user_id = old.user_id;
	count_before := public.live_todo_count(old.todos);
	if last_kept is null
		or last_kept < now() - interval '10 minutes'
		or public.live_todo_count(new.todos) <= count_before - 3
	then
		insert into public.todo_list_versions (user_id, todos, todo_count, saved_at)
		values (old.user_id, old.todos, count_before, old.updated_at);
		delete from public.todo_list_versions
		where user_id = old.user_id
			and (kept_at < now() - interval '60 days'
				or id not in (select id from public.todo_list_versions where user_id = old.user_id order by kept_at desc, id desc limit 30));
	end if;
	return new;
end;
$$;
revoke all on function public.keep_todo_list_version() from public, anon, authenticated;
revoke all on function public.live_todo_count(jsonb) from public, anon, authenticated;

drop trigger if exists keep_version on public.todo_lists;
create trigger keep_version
	before update on public.todo_lists
	for each row execute function public.keep_todo_list_version();

-- Deletes the signed-in user's account, and with it their saved list (the row goes with its user).
-- Runs with its owner's rights, as users cannot delete from auth.users themselves; it only ever
-- deletes auth.uid(), the user making the request.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
	if auth.uid() is null then
		raise exception 'not signed in' using errcode = '42501';
	end if;
	delete from auth.users where id = auth.uid();
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- Reminders while the app is closed (optional; see the README). One row per device that turned
-- them on: its Web Push subscription, its time zone, and what the send-reminders function has
-- already sent it. Users never read or write the table directly, only through the two functions
-- below; the function that sends reminders uses the service role, which row level security lets
-- through.
create table if not exists public.push_subscriptions (
	endpoint text primary key,
	user_id uuid not null references auth.users (id) on delete cascade,
	p256dh text not null,
	auth text not null,
	time_zone text not null,
	-- The local date the morning summary was last sent (or skipped, with nothing due).
	last_digest date,
	-- Keys of timed reminders already sent, so each goes out once.
	sent text[] not null default '{}',
	updated_at timestamptz not null default now(),
	constraint push_subscriptions_endpoint check (endpoint like 'https://%' and length(endpoint) <= 2048),
	constraint push_subscriptions_keys check (length(p256dh) between 1 and 200 and length(auth) between 1 and 100),
	constraint push_subscriptions_sent check (cardinality(sent) <= 1000)
);
create index if not exists push_subscriptions_user_id on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
revoke all on table public.push_subscriptions from anon, authenticated;

-- Saves this device's subscription for the signed-in user. A subscription that belonged to
-- someone else (the same browser, another account) moves to this user and starts afresh.
create or replace function public.save_push_subscription(sub_endpoint text, sub_p256dh text, sub_auth text, sub_time_zone text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
	if auth.uid() is null then
		raise exception 'not signed in' using errcode = '42501';
	end if;
	if not exists (select from auth.users where id = auth.uid()) then
		raise exception 'This account was deleted. Sign out on this device.' using errcode = '42501';
	end if;
	if not exists (select from pg_catalog.pg_timezone_names where name = sub_time_zone) then
		raise exception 'unknown time zone' using errcode = '22023';
	end if;
	insert into public.push_subscriptions as existing (endpoint, user_id, p256dh, auth, time_zone)
	values (sub_endpoint, auth.uid(), sub_p256dh, sub_auth, sub_time_zone)
	on conflict (endpoint) do update set
		p256dh = excluded.p256dh,
		auth = excluded.auth,
		time_zone = excluded.time_zone,
		updated_at = now(),
		user_id = excluded.user_id,
		sent = case when existing.user_id = excluded.user_id then existing.sent else '{}' end,
		last_digest = case when existing.user_id = excluded.user_id then existing.last_digest end;
	-- At most 20 devices each: the oldest go.
	delete from public.push_subscriptions
	where user_id = auth.uid()
		and endpoint not in (
			select endpoint from public.push_subscriptions where user_id = auth.uid() order by updated_at desc limit 20
		);
end;
$$;

revoke all on function public.save_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;

-- Stops reminders to one of the signed-in user's devices.
create or replace function public.delete_push_subscription(sub_endpoint text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
	if auth.uid() is null then
		raise exception 'not signed in' using errcode = '42501';
	end if;
	delete from public.push_subscriptions where endpoint = sub_endpoint and user_id = auth.uid();
end;
$$;

revoke all on function public.delete_push_subscription(text) from public, anon;
grant execute on function public.delete_push_subscription(text) to authenticated;

-- A random secret the scheduler (supabase/reminders.sql) sends with each call to send-reminders,
-- so nobody else can make it run. Only the service role can read it.
create table if not exists public.reminder_runner (
	id boolean primary key default true check (id),
	secret uuid not null default gen_random_uuid()
);
alter table public.reminder_runner enable row level security;
revoke all on table public.reminder_runner from anon, authenticated;
insert into public.reminder_runner default values on conflict do nothing;

-- Calendar feed (optional; see the README): a secret link per user, which the calendar-feed
-- function answers with the user's dated todos as an iCalendar file that calendar apps subscribe
-- to. Anyone holding the link can read the feed, so it can be replaced by a new one (which stops
-- the old one working) or turned off. Users reach the table only through calendar_feed below.
create table if not exists public.calendar_feeds (
	user_id uuid primary key references auth.users (id) on delete cascade,
	token uuid not null unique default gen_random_uuid(),
	created_at timestamptz not null default now()
);
alter table public.calendar_feeds enable row level security;
revoke all on table public.calendar_feeds from anon, authenticated;

-- feed_action: 'get' returns the signed-in user's link token, or null if they have none;
-- 'new' makes one (replacing any old one) and returns it; 'off' deletes it and returns null.
create or replace function public.calendar_feed(feed_action text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
	feed uuid;
begin
	if auth.uid() is null then
		raise exception 'not signed in' using errcode = '42501';
	end if;
	if not exists (select from auth.users where id = auth.uid()) then
		raise exception 'This account was deleted. Sign out on this device.' using errcode = '42501';
	end if;
	if feed_action = 'get' then
		select token into feed from public.calendar_feeds where user_id = auth.uid();
	elsif feed_action = 'new' then
		insert into public.calendar_feeds (user_id, token) values (auth.uid(), gen_random_uuid())
		on conflict (user_id) do update set token = excluded.token, created_at = now()
		returning token into feed;
	elsif feed_action = 'off' then
		delete from public.calendar_feeds where user_id = auth.uid();
	else
		raise exception 'unknown action' using errcode = '22023';
	end if;
	return feed;
end;
$$;

revoke all on function public.calendar_feed(text) from public, anon;
grant execute on function public.calendar_feed(text) to authenticated;

-- Tell open apps when a list changes, so other devices update within a second or two.
-- Realtime applies the read policy above, so each user only hears about their own list.
do $$
begin
	alter publication supabase_realtime add table public.todo_lists;
exception
	when duplicate_object then null; -- already added
end;
$$;
