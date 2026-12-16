// Sends reminders to devices that turned them on, while the app is closed. Supabase runs it on
// Deno; supabase/reminders.sql has the database call it every minute. See the README's
// "Reminders while the app is closed".
//
// GET answers with the public VAPID key, which the app needs to subscribe.
// POST (from the scheduler, with the secret from public.reminder_runner) sends what is due.
// POST with a token (from the service worker, when a reminder's Done or Snooze button is pressed)
// applies that button to the todo; the token, signed when the reminder went out, is the proof.
import { createClient } from '@supabase/supabase-js';
// @deno-types="@types/web-push"
import webpush from 'web-push';
import { planReminders, readReminderTodos } from '../_shared/reminders.ts';
import { ACTION_TOKEN_DAYS, actionKey, signAction, verifyAction } from '../_shared/action-token.ts';
import { applyReminderAction, isReminderAction } from '../_shared/todo-actions.ts';

const CORS = {
	'Access-Control-Allow-Origin': '*',
	'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
	'Access-Control-Allow-Headers': 'apikey, authorization, content-type, x-client-info',
};

interface Subscription {
	endpoint: string;
	user_id: string;
	p256dh: string;
	auth: string;
	time_zone: string;
	last_digest: string | null;
	sent: string[];
}

/** The database, with the service role: it reads every device and list, past row level security. */
function connect(url: string, serviceKey: string) {
	return createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

type Db = ReturnType<typeof connect>;

function env(name: string): string | undefined {
	return Deno.env.get(name) || undefined;
}

/** A push service's answer meaning the subscription is gone for good (unsubscribed, expired). */
function isGone(error: unknown): boolean {
	const status = (error as { statusCode?: number } | null)?.statusCode;
	return status === 404 || status === 410;
}

export async function handleReminders(request: Request, now = new Date()): Promise<Response> {
	const publicKey = env('VAPID_PUBLIC_KEY');
	const privateKey = env('VAPID_PRIVATE_KEY');

	if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });
	if (request.method === 'GET') return Response.json({ publicKey: publicKey ?? null }, { headers: CORS });
	if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });

	const url = env('SUPABASE_URL');
	const serviceKey = env('SUPABASE_SERVICE_ROLE_KEY');
	if (!url || !serviceKey) return new Response('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are missing', { status: 500 });
	const db = connect(url, serviceKey);

	let body: unknown = null;
	try {
		body = JSON.parse(await request.text());
	} catch {
		// The scheduler's body is not needed; a button's is, and is checked below.
	}
	if (typeof body === 'object' && body !== null && 'token' in body) {
		return handleAction(db, body as Record<string, unknown>, privateKey, now);
	}

	const runner = await db.from('reminder_runner').select('secret').maybeSingle<{ secret: string }>();
	if (runner.error) return new Response(runner.error.message, { status: 500 });
	if (!runner.data || request.headers.get('x-reminder-secret') !== runner.data.secret) {
		return new Response('Unauthorized', { status: 401 });
	}
	if (!publicKey || !privateKey) return new Response('VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY are not set', { status: 500 });
	webpush.setVapidDetails(env('VAPID_SUBJECT') ?? 'mailto:reminders@example.com', publicKey, privateKey);
	const key = await actionKey(privateKey);
	// Where the service worker sends a button press: this function.
	const actionUrl = `${url.replace(/\/+$/, '')}/functions/v1/send-reminders`;
	const expires = Math.floor(now.getTime() / 1000) + ACTION_TOKEN_DAYS * 24 * 60 * 60;

	const subscriptions = await db.from('push_subscriptions').select('endpoint, user_id, p256dh, auth, time_zone, last_digest, sent').returns<Subscription[]>();
	if (subscriptions.error) return new Response(subscriptions.error.message, { status: 500 });
	const devices = subscriptions.data;
	const userIds = [...new Set(devices.map((device) => device.user_id))];
	const lists = userIds.length === 0
		? { data: [], error: null }
		: await db.from('todo_lists').select('user_id, todos').in('user_id', userIds).returns<{ user_id: string; todos: unknown }[]>();
	if (lists.error) return new Response(lists.error.message, { status: 500 });
	const todosOf = new Map(lists.data.map((row) => [row.user_id, readReminderTodos(row.todos)]));

	let sentCount = 0;
	let removed = 0;
	let failed = 0;
	for (const device of devices) {
		let plan;
		try {
			plan = planReminders({ todos: todosOf.get(device.user_id) ?? [], timeZone: device.time_zone, now, sent: device.sent, lastDigest: device.last_digest });
		} catch (error) {
			console.error('Could not plan reminders for a device', error);
			failed++;
			continue;
		}
		const undelivered = new Set<string>();
		let gone = false;
		for (const message of plan.messages) {
			try {
				// A reminder about one todo gets Done and Snooze buttons (public/push-sw.js shows them).
				const buttons = message.target
					? { actionUrl, token: await signAction({ ...message.target, userId: device.user_id, timeZone: device.time_zone, expires }, key) }
					: {};
				await webpush.sendNotification(
					{ endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
					JSON.stringify({ title: message.title, body: message.body, tag: message.tag, ...buttons }),
					{ TTL: 60 * 60, urgency: 'high' },
				);
				sentCount++;
			} catch (error) {
				if (isGone(error)) {
					gone = true;
					break;
				}
				console.error('Could not send a reminder', (error as { statusCode?: number }).statusCode ?? error);
				failed++;
				// Not marked as sent, so the next run tries again (until it is too late to matter).
				for (const key of message.key.split(',')) undelivered.add(key);
			}
		}
		if (gone) {
			await db.from('push_subscriptions').delete().eq('endpoint', device.endpoint);
			removed++;
			continue;
		}
		const sent = plan.sent.filter((key) => !undelivered.has(key));
		const digestFailed = plan.digestDate !== undefined && undelivered.has(`digest:${plan.digestDate}`);
		const lastDigest = plan.digestDate !== undefined && !digestFailed ? plan.digestDate : device.last_digest;
		const sameSent = sent.length === device.sent.length && sent.every((key, i) => key === device.sent[i]);
		if (!sameSent || lastDigest !== device.last_digest) {
			const update = await db.from('push_subscriptions').update({ sent, last_digest: lastDigest }).eq('endpoint', device.endpoint);
			if (update.error) console.error('Could not record sent reminders', update.error.message);
		}
	}

	return Response.json({ devices: devices.length, sent: sentCount, removed, failed });
}

const json = (value: unknown, status = 200) => Response.json(value, { status, headers: CORS });

/** Saves trying this many times when another device saves the list at the same moment. */
const SAVE_ATTEMPTS = 3;

/** A reminder's Done or Snooze button, pressed while the app is closed. */
async function handleAction(
	db: Db,
	body: Record<string, unknown>,
	privateKey: string | undefined,
	now: Date,
): Promise<Response> {
	if (!privateKey) return json({ error: 'VAPID_PRIVATE_KEY is not set' }, 500);
	if (!isReminderAction(body.action)) return json({ error: 'Unknown action' }, 400);
	const claims = await verifyAction(body.token, await actionKey(privateKey), now);
	if (!claims) return json({ error: 'This reminder has expired. Open the app instead.' }, 401);

	for (let attempt = 0; attempt < SAVE_ATTEMPTS; attempt++) {
		const row = await db.from('todo_lists').select('todos, revision').eq('user_id', claims.userId).maybeSingle<{ todos: unknown; revision: number }>();
		if (row.error) return json({ error: row.error.message }, 500);
		if (!row.data) return json({ outcome: 'stale' });
		const result = applyReminderAction(row.data.todos, claims, body.action, now, claims.timeZone);
		if (result.todos === null) return json({ outcome: result.outcome });
		// Saved like the app saves: only if no other device saved in between, with the revision
		// moving on, so open apps hear about it and merge it in.
		const saved = await db
			.from('todo_lists')
			.update({ todos: result.todos, revision: row.data.revision + 1, updated_at: now.toISOString() })
			.eq('user_id', claims.userId)
			.eq('revision', row.data.revision)
			.select('revision');
		if (saved.error) return json({ error: saved.error.message }, 500);
		if (saved.data.length > 0) {
			return json({ outcome: result.outcome, due: result.due, time: result.time });
		}
	}
	return json({ error: 'The list kept changing. Try again.' }, 409);
}
