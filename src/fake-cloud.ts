import { vi } from 'vitest';
import type { CalendarAction, CloudBackend, CloudUser, InviteAction, ListMember, ListVersion, RemoteList, SharedListInfo } from './cloud';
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

	/** Shared lists, by id, as supabase/schema.sql keeps them. */
	shared = new Map<string, FakeSharedList>();
	private sharedListeners = new Map<string, Set<() => void>>();

	/** A shared list's todo texts, for assertions. */
	sharedTexts(listId: string): string[] {
		return toTodos(this.shared.get(listId)?.saved ?? []).map((todo) => todo.text);
	}

	member(listId: string, user: CloudUser | null): FakeSharedList {
		if (this.failure) throw new Error(this.failure);
		const list = this.shared.get(listId);
		if (!user || !list?.members.some((member) => member.userId === user.id)) throw new Error('You are no longer in this shared list.');
		return list;
	}

	listShared(user: CloudUser | null): SharedListInfo[] {
		if (this.failure) throw new Error(this.failure);
		return [...this.shared.values()]
			.filter((list) => user && list.members.some((member) => member.userId === user.id))
			.map(({ id, name, ownerId, members }) => ({ id, name, ownerId, members: [...members] }));
	}

	createShared(user: CloudUser | null, name: string, todos: Todo[]): string {
		if (this.failure) throw new Error(this.failure);
		if (!user) throw new Error('not signed in');
		const id = crypto.randomUUID();
		this.shared.set(id, { id, name: name.trim(), ownerId: user.id, members: [{ userId: user.id, email: user.email }], revision: 1, saved: todos.map(toSaved), invite: null });
		return id;
	}

	loadShared(user: CloudUser | null, listId: string): RemoteList | null {
		if (this.failure) throw new Error(this.failure);
		const list = this.shared.get(listId);
		if (!user || !list?.members.some((member) => member.userId === user.id)) return null;
		return { revision: list.revision, todos: toTodos(list.saved) };
	}

	saveShared(user: CloudUser | null, listId: string, expected: number, todos: Todo[]): number | null {
		const list = this.member(listId, user);
		const before = this.beforeNextSave;
		this.beforeNextSave = null;
		before?.();
		if (expected !== list.revision) return null;
		list.revision += 1;
		list.saved = todos.map(toSaved);
		this.notifyShared(listId);
		return list.revision;
	}

	/** Someone else saving a shared list. */
	putShared(listId: string, todos: Todo[]): void {
		const list = this.shared.get(listId);
		if (!list) return;
		list.revision += 1;
		list.saved = todos.map(toSaved);
		this.notifyShared(listId);
	}

	invite(user: CloudUser | null, listId: string, action: InviteAction): string | null {
		const list = this.member(listId, user);
		if (action === 'new') list.invite = crypto.randomUUID();
		if (action === 'off') list.invite = null;
		return list.invite;
	}

	join(user: CloudUser | null, invite: string): string {
		if (this.failure) throw new Error(this.failure);
		if (!user) throw new Error('not signed in');
		const list = [...this.shared.values()].find((found) => found.invite !== null && found.invite === invite);
		if (!list) throw new Error('This invite link no longer works. Ask for a new one.');
		if (!list.members.some((member) => member.userId === user.id)) list.members.push({ userId: user.id, email: user.email });
		return list.id;
	}

	rename(user: CloudUser | null, listId: string, name: string): void {
		this.member(listId, user).name = name.trim();
	}

	/** Takes someone out of a list, passing it on or deleting it as the database does. */
	dropMember(listId: string, userId: string): void {
		const list = this.shared.get(listId);
		if (!list) return;
		list.members = list.members.filter((member) => member.userId !== userId);
		if (list.ownerId === userId) {
			const heir = list.members[0];
			if (heir) list.ownerId = heir.userId;
			else this.shared.delete(listId);
		}
		this.notifyShared(listId);
	}

	deleteShared(user: CloudUser | null, listId: string): void {
		const list = this.member(listId, user);
		if (list.ownerId !== user?.id) throw new Error('Only the list\'s owner can delete it.');
		this.shared.delete(listId);
		this.notifyShared(listId);
	}

	subscribeShared(listId: string, listener: () => void): () => void {
		const listeners = this.sharedListeners.get(listId) ?? new Set();
		this.sharedListeners.set(listId, listeners);
		listeners.add(listener);
		return () => { listeners.delete(listener); };
	}

	private notifyShared(listId: string): void {
		for (const listener of this.sharedListeners.get(listId) ?? []) setTimeout(listener, 0);
	}
}

interface FakeSharedList {
	id: string;
	name: string;
	ownerId: string;
	members: ListMember[];
	revision: number;
	saved: unknown[];
	invite: string | null;
}

export const BOB: CloudUser = { id: '22222222-2222-2222-2222-222222222222', email: 'bob@example.com' };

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
		listSharedLists: vi.fn(() => Promise.resolve().then(() => server.listShared(current))),
		createSharedList: vi.fn((name: string, todos: Todo[]) => Promise.resolve().then(() => server.createShared(current, name, todos))),
		loadShared: vi.fn((listId: string) => Promise.resolve().then(() => server.loadShared(current, listId))),
		saveShared: vi.fn((listId: string, expected: number, todos: Todo[]) => Promise.resolve().then(() => server.saveShared(current, listId, expected, todos))),
		subscribeShared: (listId: string, onChange: () => void) => server.subscribeShared(listId, onChange),
		renameSharedList: vi.fn((listId: string, name: string) => Promise.resolve().then(() => { server.rename(current, listId, name); })),
		sharedInvite: vi.fn((listId: string, action: InviteAction) => Promise.resolve().then(() => {
			const token = server.invite(current, listId, action);
			return token ? `https://example.com/todo-list/?join=${token}` : null;
		})),
		joinSharedList: vi.fn((invite: string) => Promise.resolve().then(() => server.join(current, invite))),
		leaveSharedList: vi.fn((listId: string) => Promise.resolve().then(() => {
			server.member(listId, current);
			if (current) server.dropMember(listId, current.id);
		})),
		removeListMember: vi.fn((listId: string, userId: string) => Promise.resolve().then(() => {
			const list = server.member(listId, current);
			if (list.ownerId !== current?.id) throw new Error('Only the list\'s owner can remove people.');
			server.dropMember(listId, userId);
		})),
		deleteSharedList: vi.fn((listId: string) => Promise.resolve().then(() => { server.deleteShared(current, listId); })),
		calendarFeed: vi.fn((action: CalendarAction) => Promise.resolve().then(() => {
			if (action === 'new') server.calendarToken = crypto.randomUUID();
			if (action === 'off') server.calendarToken = null;
			return server.calendarToken ? `https://fake.supabase.co/functions/v1/calendar-feed?token=${server.calendarToken}` : null;
		})),
	} satisfies CloudBackend;
	return Object.assign(backend, { setUser });
}
