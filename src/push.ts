/**
 * This device's Web Push subscription, for reminders while the app is closed. The browser's push
 * service hands out an endpoint and keys; the server (supabase/functions/send-reminders) sends
 * to them. Needs a service worker, so it only works in the built app, not in `npm run dev`.
 */

export interface PushDevice {
	endpoint: string;
	p256dh: string;
	auth: string;
	/** The device's IANA time zone, so "9:00" and "15:30" mean its local clock. */
	timeZone: string;
}

export function pushSupported(): boolean {
	return typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof window !== 'undefined' && 'PushManager' in window;
}

function bytesFromBase64Url(text: string): Uint8Array<ArrayBuffer> {
	const base64 = text.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(text.length / 4) * 4, '=');
	const binary = atob(base64);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
	return bytes;
}

function sameBytes(a: ArrayBuffer | null, b: Uint8Array): boolean {
	if (a?.byteLength !== b.length) return false;
	const view = new Uint8Array(a);
	return view.every((byte, i) => byte === b[i]);
}

async function registration(): Promise<ServiceWorkerRegistration | undefined> {
	return pushSupported() ? navigator.serviceWorker.getRegistration() : undefined;
}

/** Subscribes this device (or reuses its subscription) for the server with this public key. */
export async function subscribeDevice(publicKey: string): Promise<PushDevice> {
	const worker = await registration();
	if (!worker) throw new Error('The app is still getting ready to work offline. Reload the page and try again.');
	const key = bytesFromBase64Url(publicKey);
	let subscription = await worker.pushManager.getSubscription();
	// A subscription made for another server key (the keys were replaced) cannot be reused.
	if (subscription && !sameBytes(subscription.options.applicationServerKey, key)) {
		await subscription.unsubscribe();
		subscription = null;
	}
	subscription ??= await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
	const { keys } = subscription.toJSON();
	if (!keys?.p256dh || !keys.auth) throw new Error('This browser gave an incomplete push subscription.');
	return { endpoint: subscription.endpoint, p256dh: keys.p256dh, auth: keys.auth, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone };
}

/** This device's subscription endpoint, if it has one. */
export async function deviceEndpoint(): Promise<string | null> {
	try {
		return (await (await registration())?.pushManager.getSubscription())?.endpoint ?? null;
	} catch {
		return null;
	}
}

/** Ends this device's subscription; returns the endpoint it had, so the server can forget it too. */
export async function unsubscribeDevice(): Promise<string | null> {
	try {
		const subscription = await (await registration())?.pushManager.getSubscription();
		if (!subscription) return null;
		await subscription.unsubscribe();
		return subscription.endpoint;
	} catch {
		return null;
	}
}
