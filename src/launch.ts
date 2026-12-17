import type { Filter } from './todos';

/**
 * What the app was opened to do, read from its address: a home-screen shortcut ("New task",
 * "Today", "Upcoming"; see vite.config.ts) or something shared to it from another app (the
 * manifest's share_target). Our parameter names are distinctive, so they never clash with a
 * sign-in link's.
 */
export interface Launch {
	/** The view to open on. */
	filter: Filter | null;
	/** Put the cursor in the new-todo box. */
	focusNew: boolean;
	/** Text shared from another app, for the new-todo box: the person still chooses to add it. */
	shared: string | null;
	/** An invite to a shared list (the link from Share this list). */
	join: string | null;
}

const VIEWS: Record<string, Filter> = { today: 'Today', upcoming: 'Upcoming' };
const PARAMS = ['view', 'new', 'shared_title', 'shared_text', 'shared_url', 'join'];

const INVITE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Longer than this, shared text is cut: a whole article pasted as a todo helps no one. */
const MAX_SHARED = 500;

/** One line from a shared title, text and link, without repeating any of them. */
export function sharedText(title: string, text: string, url: string): string | null {
	const parts: string[] = [];
	for (const raw of [title, text, url]) {
		const part = raw.replace(/\s+/g, ' ').trim();
		// Apps often send the link inside the text as well, or the title again as the text.
		if (part && !parts.some((kept) => kept.includes(part))) parts.push(part);
	}
	const joined = parts.join(' ').slice(0, MAX_SHARED).trim();
	return joined || null;
}

export function readLaunch(href: string): Launch {
	const params = new URL(href).searchParams;
	const shared = sharedText(params.get('shared_title') ?? '', params.get('shared_text') ?? '', params.get('shared_url') ?? '');
	return {
		filter: VIEWS[params.get('view') ?? ''] ?? null,
		focusNew: params.has('new') || shared !== null,
		shared,
		join: INVITE.test(params.get('join') ?? '') ? params.get('join') : null,
	};
}

/** The address without our parameters, so a reload does not share or switch view again. */
export function withoutLaunch(href: string): string {
	const url = new URL(href);
	for (const name of PARAMS) url.searchParams.delete(name);
	return url.href;
}
