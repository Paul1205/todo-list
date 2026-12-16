// Serves a user's dated todos as an iCalendar file, for calendar apps to subscribe to. The link
// carries the user's secret feed token (public.calendar_feeds, made in the app's menu); there is
// no sign-in, as calendar apps cannot sign in. See the README's "Calendar feed".
import { createClient } from '@supabase/supabase-js';
import { buildCalendar } from '../_shared/ics.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function env(name: string): string | undefined {
	return Deno.env.get(name) || undefined;
}

const notFound = () => new Response('No calendar here. Make a new link in the app.', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

export async function handleFeed(request: Request, now = new Date()): Promise<Response> {
	if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
	const token = new URL(request.url).searchParams.get('token') ?? '';
	if (!UUID.test(token)) return notFound();

	const url = env('SUPABASE_URL');
	const serviceKey = env('SUPABASE_SERVICE_ROLE_KEY');
	if (!url || !serviceKey) return new Response('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are missing', { status: 500 });
	// The service role reads past row level security: the token is what limits this to one user.
	const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

	const feed = await db.from('calendar_feeds').select('user_id').eq('token', token.toLowerCase()).maybeSingle<{ user_id: string }>();
	if (feed.error) return new Response(feed.error.message, { status: 500 });
	if (!feed.data) return notFound();
	const list = await db.from('todo_lists').select('todos').eq('user_id', feed.data.user_id).maybeSingle<{ todos: unknown }>();
	if (list.error) return new Response(list.error.message, { status: 500 });

	const body = buildCalendar(list.data?.todos ?? [], now);
	return new Response(request.method === 'HEAD' ? null : body, {
		headers: {
			'Content-Type': 'text/calendar; charset=utf-8',
			'Content-Disposition': 'inline; filename="todo-list.ics"',
			// Calendar apps poll; a few minutes' caching spares the database. Private: it is personal.
			'Cache-Control': 'private, max-age=300',
		},
	});
}
