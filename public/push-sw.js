// Loaded by the service worker (see vite.config.ts): shows the reminders the send-reminders
// function pushes, and opens the app when one is clicked.
self.addEventListener('push', (event) => {
	let message = {};
	try {
		message = event.data ? event.data.json() : {};
	} catch {
		message = { body: event.data ? event.data.text() : '' };
	}
	const title = typeof message.title === 'string' && message.title ? message.title : 'To-do list';
	event.waitUntil(
		self.registration.showNotification(title, {
			body: typeof message.body === 'string' ? message.body : '',
			tag: typeof message.tag === 'string' ? message.tag : 'todo-list',
			icon: new URL('icon-192.png', self.registration.scope).href,
			badge: new URL('icon-192.png', self.registration.scope).href,
		}),
	);
});

self.addEventListener('notificationclick', (event) => {
	event.notification.close();
	event.waitUntil(
		self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
			const open = windows.find((client) => client.url.startsWith(self.registration.scope));
			return open ? open.focus() : self.clients.openWindow(self.registration.scope);
		}),
	);
});
