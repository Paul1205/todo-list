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

-- Tell open apps when a list changes, so other devices update within a second or two.
-- Realtime applies the read policy above, so each user only hears about their own list.
do $$
begin
	alter publication supabase_realtime add table public.todo_lists;
exception
	when duplicate_object then null; -- already added
end;
$$;
