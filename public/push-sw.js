// Loaded by the service worker (see vite.config.ts): shows the reminders the send-reminders
// function pushes, and opens the app when one is clicked. A reminder about one todo also has
// Done and Snooze buttons, which tell the function directly, so the app need not be opened.
const icon = () => new URL('icon-192.png', self.registration.scope).href;

/** Where a button press goes: only ever the function, over HTTPS (or this machine, in tests). */
function actionUrlOf(data) {
	if (!data || typeof data.actionUrl !== 'string' || typeof data.token !== 'string') return null;
	try {
		const url = new URL(data.actionUrl);
		return url.protocol === 'https:' || url.hostname === 'localhost' || url.hostname === '127.0.0.1' ? url.href : null;
	} catch {
		return null;
	}
}

self.addEventListener('push', (event) => {
	let message = {};
	try {
		message = event.data ? event.data.json() : {};
	} catch {
		message = { body: event.data ? event.data.text() : '' };
	}
	const title = typeof message.title === 'string' && message.title ? message.title : 'To-do list';
	const tag = typeof message.tag === 'string' ? message.tag : 'todo-list';
	const data = { title, tag, actionUrl: message.actionUrl, token: message.token };
	event.waitUntil(
		self.registration.showNotification(title, {
			body: typeof message.body === 'string' ? message.body : '',
			tag,
			icon: icon(),
			badge: icon(),
			data,
			// Browsers without buttons (Safari) show the reminder without them.
			actions: actionUrlOf(data)
				? [{ action: 'done', title: 'Done' }, { action: 'snooze', title: 'Snooze 1 hour' }]
				: [],
		}),
	);
});

async function press(action, data) {
	try {
		const response = await fetch(actionUrlOf(data), {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ action, token: data.token }),
		});
		if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
		// "stale" means the todo was already changed elsewhere: nothing more to say.
	} catch {
		await self.registration.showNotification(`Could not ${action === 'done' ? 'mark as done' : 'snooze'}: ${data.title}`, {
			body: 'Open the to-do list to do it there.',
			tag: data.tag,
			icon: icon(),
			badge: icon(),
		});
	}
}

self.addEventListener('notificationclick', (event) => {
	event.notification.close();
	const data = event.notification.data;
	if ((event.action === 'done' || event.action === 'snooze') && actionUrlOf(data)) {
		event.waitUntil(press(event.action, data));
		return;
	}
	event.waitUntil(
		self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
			const open = windows.find((client) => client.url.startsWith(self.registration.scope));
			return open ? open.focus() : self.clients.openWindow(self.registration.scope);
		}),
	);
});
