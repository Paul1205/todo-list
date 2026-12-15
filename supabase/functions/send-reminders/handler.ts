// Sends reminders to devices that turned them on, while the app is closed. Supabase runs it on
// Deno; supabase/reminders.sql has the database call it every minute. See the README's
// "Reminders while the app is closed".
//
// GET answers with the public VAPID key, which the app needs to subscribe.
// POST (from the scheduler, with the secret from public.reminder_runner) sends what is due.
import { createClient } from '@supabase/supabase-js';
// @deno-types="@types/web-push"
import webpush from 'web-push';
import { planReminders, readReminderTodos } from '../_shared/reminders.ts';

const CORS = {
	'Access-Control-Allow-Origin': '*',
	'Access-Control-Allow-Methods': 'GET, OPTIONS',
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
	const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

	const runner = await db.from('reminder_runner').select('secret').maybeSingle<{ secret: string }>();
	if (runner.error) return new Response(runner.error.message, { status: 500 });
	if (!runner.data || request.headers.get('x-reminder-secret') !== runner.data.secret) {
		return new Response('Unauthorized', { status: 401 });
	}
	if (!publicKey || !privateKey) return new Response('VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY are not set', { status: 500 });
	webpush.setVapidDetails(env('VAPID_SUBJECT') ?? 'mailto:reminders@example.com', publicKey, privateKey);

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
				await webpush.sendNotification(
					{ endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
					JSON.stringify({ title: message.title, body: message.body, tag: message.tag }),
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
