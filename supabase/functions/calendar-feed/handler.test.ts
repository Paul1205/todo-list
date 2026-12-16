// Runs the function against a fake Supabase API. Run with:
//   deno test --allow-net --allow-env supabase/functions/calendar-feed
import { deepStrictEqual as assertEquals } from 'node:assert';
import { handleFeed } from './handler.ts';

const TOKEN = '0b7f2c1e-4a5d-4f6e-8a9b-1c2d3e4f5a6b';
const USER = '11111111-1111-1111-1111-111111111111';

Deno.test('serves the feed for a known link, and nothing for any other', async () => {
	const asked: string[] = [];
	const api = Deno.serve({ port: 0, onListen: () => {} }, (request) => {
		const url = new URL(request.url);
		asked.push(`${url.pathname} ${url.search}`);
		if (url.pathname === '/rest/v1/calendar_feeds') {
			return Response.json(url.searchParams.get('token') === `eq.${TOKEN}` ? [{ user_id: USER }] : []);
		}
		if (url.pathname === '/rest/v1/todo_lists' && url.searchParams.get('user_id') === `eq.${USER}`) {
			return Response.json([{ todos: [{ id: 'a', text: 'Dentist', status: 'Active', due: '2026-12-18', time: '09:45' }] }]);
		}
		return Response.json([]);
	});
	Deno.env.set('SUPABASE_URL', `http://localhost:${String(api.addr.port)}`);
	Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'service-role');
	const get = (query: string, method = 'GET') => handleFeed(new Request(`http://fn/calendar-feed${query}`, { method }), new Date('2026-12-16T10:00:00Z'));

	try {
		const feed = await get(`?token=${TOKEN.toUpperCase()}`);
		assertEquals(feed.status, 200);
		assertEquals(feed.headers.get('content-type'), 'text/calendar; charset=utf-8');
		const text = await feed.text();
		assertEquals(text.includes('SUMMARY:Dentist\r\n'), true);
		assertEquals(text.includes('DTSTART:20261218T094500\r\n'), true);

		const head = await get(`?token=${TOKEN}`, 'HEAD');
		assertEquals([head.status, await head.text()], [200, '']);

		// Unknown, malformed or missing links: the same answer, and malformed ones never reach the database.
		const before = asked.length;
		for (const query of ['?token=00000000-0000-4000-8000-000000000000', '?token=nope', '?token=', '']) {
			const answer = await get(query);
			assertEquals(answer.status, 404);
			await answer.body?.cancel();
		}
		assertEquals(asked.length, before + 1);
		const post = await get(`?token=${TOKEN}`, 'POST');
		assertEquals(post.status, 405);
		await post.body?.cancel();
	} finally {
		await api.shutdown();
	}
});
