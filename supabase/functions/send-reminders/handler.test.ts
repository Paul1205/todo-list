// Runs the function against a fake Supabase API and a fake push service on this machine, and
// decrypts what the push service receives, as a browser would. Run with:
//   deno test --allow-net --allow-env --allow-run=openssl --allow-read --allow-write \
//     --unsafely-ignore-certificate-errors=localhost supabase/functions/send-reminders
import { deepStrictEqual as assertEquals } from 'node:assert';
import { Buffer } from 'node:buffer';
import { createECDH, randomBytes } from 'node:crypto';
import ece from 'http_ece';
// @deno-types="@types/web-push"
import webpush from 'web-push';
import { handleReminders } from './handler.ts';
import { actionKey, signAction } from '../_shared/action-token.ts';

const SECRET = '6f1c2d6a-6d0e-4c34-9d63-4a4f9b0f7a11';
const USER = '11111111-1111-1111-1111-111111111111';

/** A browser's side of a push subscription: the keys it would hand the server. */
function browserKeys() {
	const ecdh = createECDH('prime256v1');
	ecdh.generateKeys();
	const auth = randomBytes(16);
	return { ecdh, auth, p256dh: ecdh.getPublicKey().toString('base64url'), authText: auth.toString('base64url') };
}

async function selfSignedCert(dir: string): Promise<{ cert: string; key: string }> {
	const { success } = await new Deno.Command('openssl', {
		args: ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '1', '-subj', '/CN=localhost',
			'-keyout', `${dir}/key.pem`, '-out', `${dir}/cert.pem`],
		stderr: 'null',
	}).output();
	if (!success) throw new Error('openssl failed');
	return { cert: await Deno.readTextFile(`${dir}/cert.pem`), key: await Deno.readTextFile(`${dir}/key.pem`) };
}

Deno.test('sends due reminders, encrypted for the device, once, and forgets gone devices', async () => {
	const dir = await Deno.makeTempDir();
	const { cert, key } = await selfSignedCert(dir);
	const phone = browserKeys();
	const laptop = browserKeys();

	// The push service: a phone that takes messages, and a laptop that unsubscribed.
	const pushed: { path: string; payload: unknown; ttl: string | null; authorization: string | null }[] = [];
	const push = Deno.serve({ port: 0, cert, key, onListen: () => {} }, async (request) => {
		const path = new URL(request.url).pathname;
		if (path === '/laptop') return new Response(null, { status: 410 });
		const body = Buffer.from(await request.arrayBuffer());
		const plain = ece.decrypt(body, { version: 'aes128gcm', privateKey: phone.ecdh, authSecret: phone.auth });
		pushed.push({ path, payload: JSON.parse(new TextDecoder().decode(plain)), ttl: request.headers.get('ttl'), authorization: request.headers.get('authorization') });
		return new Response(null, { status: 201 });
	});
	const pushUrl = `https://localhost:${String(push.addr.port)}`;

	// The Supabase REST API, as far as the function uses it.
	const rows = [
		{ endpoint: `${pushUrl}/phone`, user_id: USER, p256dh: phone.p256dh, auth: phone.authText, time_zone: 'Europe/Berlin', last_digest: null, sent: [] as string[] },
		{ endpoint: `${pushUrl}/laptop`, user_id: USER, p256dh: laptop.p256dh, auth: laptop.authText, time_zone: 'Europe/Berlin', last_digest: null, sent: [] as string[] },
	];
	let revision = 1;
	let todos: Record<string, unknown>[] = [
		{ id: 'a', text: 'Dentist', status: 'Active', due: '2026-12-15', time: '09:00' },
		{ id: 'b', text: 'Later', status: 'Active', due: '2026-12-15', time: '17:00' },
		{ id: 'c', text: 'Done', status: 'Completed', due: '2026-12-15', time: '09:00' },
	];
	const api = Deno.serve({ port: 0, onListen: () => {} }, async (request) => {
		const url = new URL(request.url);
		const table = url.pathname.replace('/rest/v1/', '');
		const one = (request.headers.get('accept') ?? '').includes('vnd.pgrst.object');
		const endpoint = url.searchParams.get('endpoint')?.replace(/^eq\./, '');
		if (table === 'reminder_runner') return Response.json(one ? { secret: SECRET } : [{ secret: SECRET }]);
		if (table === 'todo_lists' && request.method === 'GET') {
			// The scheduler reads every list it needs; a button reads one, with its revision.
			if (url.searchParams.get('select')?.includes('revision')) {
				assertEquals(url.searchParams.get('user_id'), `eq.${USER}`);
				return Response.json(one ? { todos, revision } : [{ todos, revision }]);
			}
			return Response.json([{ user_id: USER, todos }]);
		}
		if (table === 'todo_lists' && request.method === 'PATCH') {
			// Saved only at the revision it read, as the app does.
			if (url.searchParams.get('revision') !== `eq.${String(revision)}`) return Response.json([]);
			const update = await request.json() as { todos: Record<string, unknown>[]; revision: number };
			todos = update.todos;
			revision = update.revision;
			return Response.json([{ revision }]);
		}
		if (table === 'push_subscriptions' && request.method === 'GET') return Response.json(rows);
		const index = rows.findIndex((row) => row.endpoint === endpoint);
		if (request.method === 'DELETE') rows.splice(index, 1);
		if (request.method === 'PATCH') Object.assign(rows[index] ?? {}, await request.json());
		return new Response(null, { status: 204 });
	});

	const vapid = webpush.generateVAPIDKeys();
	Deno.env.set('SUPABASE_URL', `http://localhost:${String(api.addr.port)}`);
	Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'service-role');
	Deno.env.set('VAPID_PUBLIC_KEY', vapid.publicKey);
	Deno.env.set('VAPID_PRIVATE_KEY', vapid.privateKey);
	Deno.env.set('VAPID_SUBJECT', 'https://example.com/todo-list/');

	try {
		const run = (secret: string | null, at: string) =>
			handleReminders(new Request('http://fn/', { method: 'POST', headers: secret ? { 'x-reminder-secret': secret } : {} }), new Date(at));

		const key = await handleReminders(new Request('http://fn/'));
		assertEquals(await key.json(), { publicKey: vapid.publicKey });
		const refused = await run('wrong', '2026-12-15T08:00:00Z');
		assertEquals(refused.status, 401);
		await refused.body?.cancel();

		// 09:00 in Berlin: the morning summary and the dentist's reminder.
		const first = await run(SECRET, '2026-12-15T08:00:10Z');
		assertEquals(await first.json(), { devices: 2, sent: 2, removed: 1, failed: 0 });
		const actionUrl = `http://localhost:${String(api.addr.port)}/functions/v1/send-reminders`;
		const token = (pushed[1]?.payload as { token?: string } | undefined)?.token ?? '';
		assertEquals(pushed.map((p) => p.payload), [
			// A summary covers several todos: no buttons.
			{ title: '2 tasks due today', body: 'Dentist, Later', tag: 'todo-list-due' },
			// A reminder about one todo carries what its Done and Snooze buttons need.
			{ title: 'Dentist', body: 'Due now', tag: 'todo-a', actionUrl, token },
		]);
		assertEquals(pushed[0]?.path, '/phone');
		assertEquals(pushed[0]?.ttl, '3600');
		assertEquals(pushed[0]?.authorization?.startsWith(`vapid t=`), true);
		assertEquals(rows.map((row) => row.endpoint), [`${pushUrl}/phone`]);
		assertEquals(rows[0]?.last_digest, '2026-12-15');
		assertEquals(rows[0]?.sent, ['a@2026-12-15T09:00']);

		// A minute later: nothing new.
		const second = await run(SECRET, '2026-12-15T08:01:10Z');
		assertEquals(await second.json(), { devices: 1, sent: 0, removed: 0, failed: 0 });
		assertEquals(pushed.length, 2);

		// The buttons. The service worker posts the token back; the browser asks first (CORS).
		const press = (action: string, pressed: string, at = '2026-12-15T08:05:00Z') =>
			handleReminders(new Request('http://fn/', { method: 'POST', body: JSON.stringify({ action, token: pressed }) }), new Date(at));
		const preflight = await handleReminders(new Request('http://fn/', { method: 'OPTIONS' }));
		assertEquals(preflight.headers.get('access-control-allow-methods')?.includes('POST'), true);

		const done = await press('done', token);
		assertEquals(await done.json(), { outcome: 'done' });
		assertEquals(done.headers.get('access-control-allow-origin'), '*');
		assertEquals(todos[0], { id: 'a', text: 'Dentist', status: 'Completed', due: '2026-12-15', time: '09:00', completedAt: '2026-12-15T08:05:00.000Z' });
		assertEquals(revision, 2);
		// Pressed again, or after it changed: nothing to do.
		assertEquals(await (await press('done', token)).json(), { outcome: 'stale' });
		assertEquals(revision, 2);

		// Tokens can't be altered, forged or used after they expire.
		const forged = token.slice(0, -2) + (token.endsWith('AA') ? 'BB' : 'AA');
		assertEquals((await press('done', forged)).status, 401);
		const otherKey = await actionKey(webpush.generateVAPIDKeys().privateKey);
		const target = { userId: USER, todoId: 'b', due: '2026-12-15', time: '17:00', timeZone: 'Europe/Berlin' };
		assertEquals((await press('snooze', await signAction({ ...target, expires: 1_900_000_000 }, otherKey))).status, 401);
		const ownKey = await actionKey(vapid.privateKey);
		assertEquals((await press('snooze', await signAction({ ...target, expires: 1_700_000_000 }, ownKey))).status, 401);
		assertEquals((await press('explode', await signAction({ ...target, expires: 1_900_000_000 }, ownKey))).status, 400);

		// Snooze at 17:05 in Berlin: an hour on, at 18:05.
		const snoozed = await press('snooze', await signAction({ ...target, expires: 1_900_000_000 }, ownKey), '2026-12-15T16:05:00Z');
		assertEquals(await snoozed.json(), { outcome: 'snoozed', due: '2026-12-15', time: '18:05' });
		assertEquals(todos[1], { id: 'b', text: 'Later', status: 'Active', due: '2026-12-15', time: '18:05' });
		assertEquals(revision, 3);
	} finally {
		await push.shutdown();
		await api.shutdown();
		await Deno.remove(dir, { recursive: true });
	}
});
