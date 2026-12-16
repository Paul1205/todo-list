-- Has the database call the send-reminders function every minute, so reminders go out while the
-- app is closed. Run it once in the Supabase dashboard (SQL Editor → New query), after
-- supabase/schema.sql and after deploying the function (see the README), with YOUR-PROJECT-REF
-- below replaced by your project's ref (the part before .supabase.co in the project URL).
-- Running it again is safe: it replaces the schedule.

-- pg_cron runs jobs on a schedule; pg_net makes HTTP requests from the database.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

select cron.schedule(
	'send-reminders',
	'* * * * *',
	$job$
	select net.http_post(
		url := 'https://YOUR-PROJECT-REF.supabase.co/functions/v1/send-reminders',
		headers := jsonb_build_object(
			'Content-Type', 'application/json',
			'X-Reminder-Secret', (select secret::text from public.reminder_runner)
		),
		body := '{}'::jsonb,
		timeout_milliseconds := 30000
	);
	$job$
);

-- To stop reminders for everyone: select cron.unschedule('send-reminders');
