/**
 * The token behind a reminder's Done and Snooze buttons. The service worker sends it back when a
 * button is pressed; it says which user's todo, as it was when the reminder went out, and it is
 * signed, so nobody can make one up for someone else's list. It needs no sign-in, which is the
 * point: the app is closed when the button is pressed.
 *
 * Signed with HMAC-SHA-256 under a key derived from the function's VAPID private key, a secret
 * it already has, so there is nothing more to set up. Web Crypto only: runs in Deno and in tests.
 */
import type { ReminderTarget } from './todo-actions.ts';

export interface ActionClaims extends ReminderTarget {
	userId: string;
	timeZone: string;
	/** Seconds since 1970: the buttons stop working after this. */
	expires: number;
}

/** How long a reminder's buttons keep working. */
export const ACTION_TOKEN_DAYS = 7;

const encoder = new TextEncoder();

function base64url(bytes: Uint8Array): string {
	let binary = '';
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64url(text: string): Uint8Array<ArrayBuffer> | null {
	if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
	try {
		const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
		return Uint8Array.from(binary, (char) => char.charCodeAt(0));
	} catch {
		return null;
	}
}

/** The signing key, from a secret the function holds (its VAPID private key). */
export async function actionKey(secret: string): Promise<CryptoKey> {
	const material = await crypto.subtle.digest('SHA-256', encoder.encode(`todo-list reminder actions v1\n${secret}`));
	return crypto.subtle.importKey('raw', material, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

export async function signAction(claims: ActionClaims, key: CryptoKey): Promise<string> {
	const body = base64url(encoder.encode(JSON.stringify({
		v: 1, u: claims.userId, t: claims.todoId, d: claims.due, h: claims.time, z: claims.timeZone, x: claims.expires,
	})));
	const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(body)));
	return `${body}.${base64url(signature)}`;
}

/** The claims in a token, or null if it is malformed, forged, altered or expired. */
export async function verifyAction(token: unknown, key: CryptoKey, now: Date): Promise<ActionClaims | null> {
	if (typeof token !== 'string' || token.length > 2048) return null;
	const [body, signature, ...rest] = token.split('.');
	if (body === undefined || signature === undefined || rest.length > 0) return null;
	const signatureBytes = fromBase64url(signature);
	// crypto.subtle.verify compares in constant time.
	if (!signatureBytes || !(await crypto.subtle.verify('HMAC', key, signatureBytes, encoder.encode(body)))) return null;
	const bodyBytes = fromBase64url(body);
	if (!bodyBytes) return null;
	let parsed: unknown;
	try {
		parsed = JSON.parse(new TextDecoder().decode(bodyBytes));
	} catch {
		return null;
	}
	if (typeof parsed !== 'object' || parsed === null) return null;
	const { v, u, t, d, h, z, x } = parsed as Record<string, unknown>;
	if (v !== 1 || typeof u !== 'string' || typeof t !== 'string' || typeof d !== 'string' || typeof h !== 'string' || typeof z !== 'string' || typeof x !== 'number') return null;
	if (x * 1000 <= now.getTime()) return null;
	return { userId: u, todoId: t, due: d, time: h, timeZone: z, expires: x };
}
