import { vi } from 'vitest';
import type { CalendarAction, CloudBackend, CloudUser, ListVersion, RemoteList } from './cloud';
import { toSaved, toTodos, type Todo } from './todos';
import type { PushDevice } from './push';

/** An in-memory stand-in for the Supabase project, shared by any number of fake devices. */
export class FakeServer {
	revision = 0;
	saved: unknown[] = [];
	/** When set, load and save fail with this message, as if the network were down. */
	failure: string | null = null;
	/** Runs once just before the next save is applied, e.g. to make another device save first. */
	beforeNextSave: (() => void) | null = null;
	private listeners = new Set<() => void>();

	get todos(): Todo[] {
		return toTodos(this.saved);
	}

	texts(): string[] {
		return this.todos.map((todo) => todo.text);
	}

	/** Another device saving, which also notifies every subscribed device. */
	put(todos: Todo[]): void {
		this.revision += 1;
		this.saved = todos.map(toSaved);
		this.notify();
	}

	load(): RemoteList {
		if (this.failure) throw new Error(this.failure);
		return { revision: this.revision, todos: this.todos };
	}

	save(expected: number, todos: Todo[]): number | null {
		if (this.failure) throw new Error(this.failure);
		if (this.deleted) throw new Error('This account was deleted. Sign out on this device.');
		const before = this.beforeNextSave;
		this.beforeNextSave = null;
		before?.();
		if (expected !== this.revision) return null;
		if (this.revision > 0) {
			const kept = { id: this.revision, savedAt: new Date().toISOString(), count: this.todos.filter((todo) => todo.deletedAt === null).length, saved: this.saved };
			this.versions = [kept, ...this.versions].slice(0, 30);
		}
		this.revision += 1;
		this.saved = todos.map(toSaved);
		this.notify();
		return this.revision;
	}

	/** Set once the account is deleted: saving is refused, as the database does. */
	deleted = false;

	/** The account is deleted, and the list with it. */
	deleteAccount(): void {
		if (this.failure) throw new Error(this.failure);
		this.revision = 0;
		this.saved = [];
		this.deleted = true;
	}

	/** Earlier versions of the list, newest first: here every save keeps one. */
	versions: (ListVersion & { saved: unknown[] })[] = [];

	/** The user's calendar feed token, if they made one. */
	calendarToken: string | null = null;

	subscribe(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => { this.listeners.delete(listener); };
	}

	private notify(): void {
		// Realtime events arrive a moment later, after the request that caused them.
		for (const listener of this.listeners) setTimeout(listener, 0);
	}
}

export const ALICE: CloudUser = { id: '11111111-1111-1111-1111-111111111111', email: 'alice@example.com' };

/** One device's connection to the fake server, signed in as `user` (or signed out). */
export function fakeBackend(server: FakeServer, user: CloudUser | null = ALICE) {
	let current = user;
	const listeners = new Set<(user: CloudUser | null) => void>();
	const setUser = (next: CloudUser | null) => {
		current = next;
		for (const listener of listeners) listener(next);
	};
	const backend = {
		getUser: vi.fn(() => Promise.resolve(current)),
		onUserChange: (listener: (user: CloudUser | null) => void) => {
			listeners.add(listener);
			return () => { listeners.delete(listener); };
		},
		sendSignInEmail: vi.fn<(email: string) => Promise<void>>(() => Promise.resolve()),
		verifyCode: vi.fn((_email: string, code: string) => {
			if (code !== '123456') return Promise.reject(new Error('Token has expired or is invalid'));
			current = ALICE;
			return Promise.resolve();
		}),
		signOut: vi.fn(() => {
			setUser(null);
			return Promise.resolve();
		}),
		deleteAccount: vi.fn(() => Promise.resolve().then(() => { server.deleteAccount(); })),
		load: vi.fn<(userId: string) => Promise<RemoteList>>(() => Promise.resolve().then(() => server.load())),
		save: vi.fn((expected: number, todos: Todo[]) => Promise.resolve().then(() => server.save(expected, todos))),
		subscribe: (_userId: string, onChange: () => void) => server.subscribe(onChange),
		pushKey: vi.fn<() => Promise<string | null>>(() => Promise.resolve(null)),
		savePushDevice: vi.fn<(device: PushDevice) => Promise<void>>(() => Promise.resolve()),
		deletePushDevice: vi.fn<(endpoint: string) => Promise<void>>(() => Promise.resolve()),
		listVersions: vi.fn(() => Promise.resolve().then(() => server.versions.map(({ id, savedAt, count }) => ({ id, savedAt, count })))),
		loadVersion: vi.fn((id: number) => Promise.resolve().then(() => toTodos(server.versions.find((version) => version.id === id)?.saved ?? []))),
		calendarFeed: vi.fn((action: CalendarAction) => Promise.resolve().then(() => {
			if (action === 'new') server.calendarToken = crypto.randomUUID();
			if (action === 'off') server.calendarToken = null;
			return server.calendarToken ? `https://fake.supabase.co/functions/v1/calendar-feed?token=${server.calendarToken}` : null;
		})),
	} satisfies CloudBackend;
	return Object.assign(backend, { setUser });
}
