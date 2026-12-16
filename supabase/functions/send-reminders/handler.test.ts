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
	const todos = [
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
		if (table === 'todo_lists') return Response.json([{ user_id: USER, todos }]);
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
		assertEquals(pushed.map((p) => p.payload), [
			{ title: '2 tasks due today', body: 'Dentist, Later', tag: 'todo-list-due' },
			{ title: 'Dentist', body: 'Due now', tag: 'todo-a' },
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
	} finally {
		await push.shutdown();
		await api.shutdown();
		await Deno.remove(dir, { recursive: true });
	}
});
