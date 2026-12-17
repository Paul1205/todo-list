-- The parts of a Supabase project that ../schema.sql relies on, for testing it on plain
-- PostgreSQL: the anon and authenticated roles, auth.users, auth.uid() (which Supabase reads
-- from the request's JWT; here from a setting the tests change), Supabase's default grants on
-- new tables and functions, and the realtime publication.
do $$
begin
	if not exists (select from pg_roles where rolname = 'anon') then create role anon nologin; end if;
	if not exists (select from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end;
$$;

create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$
	select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth, public to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;

alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on functions to anon, authenticated;

set client_min_messages = error; -- "wal_level is insufficient": irrelevant without subscribers
create publication supabase_realtime;
reset client_min_messages;
