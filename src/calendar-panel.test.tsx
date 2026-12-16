import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Board } from './board';
import { FakeServer, fakeBackend } from './fake-cloud';

beforeEach(() => {
	localStorage.clear();
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

const LINK = /^https:\/\/fake\.supabase\.co\/functions\/v1\/calendar-feed\?token=[0-9a-f-]{36}$/;

describe('the calendar feed in the menu', () => {
	it('fetches nothing until asked, then makes, copies, replaces and turns off the link', async () => {
		const user = userEvent.setup();
		const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
		const server = new FakeServer();
		const backend = fakeBackend(server);
		render(<Board cloud={backend} />);
		await user.click(screen.getByRole('button', { name: /^Sync and backup/ }));
		const get = await screen.findByRole('button', { name: 'Get calendar link' });
		expect(backend.calendarFeed).not.toHaveBeenCalled();

		await user.click(get);
		const link = await screen.findByRole('textbox', { name: 'Calendar link' });
		expect(link).toHaveFocus();
		const first = (link as HTMLInputElement).value;
		expect(first).toMatch(LINK);
		// It asked for the existing link first, and made one as there was none.
		expect(backend.calendarFeed.mock.calls.map(([action]) => action)).toEqual(['get', 'new']);

		await user.click(screen.getByRole('button', { name: 'Copy link' }));
		expect(writeText).toHaveBeenCalledWith(first);
		expect(screen.getByText('Calendar link copied.')).toBeInTheDocument();

		// A new link needs confirming; Cancel keeps the old one and goes back to the button.
		await user.click(screen.getByRole('button', { name: 'New link…' }));
		expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
		await user.click(screen.getByRole('button', { name: 'Cancel' }));
		expect(screen.getByRole('button', { name: 'New link…' })).toHaveFocus();
		await user.click(screen.getByRole('button', { name: 'New link…' }));
		await user.click(screen.getByRole('button', { name: 'Make new link' }));
		await waitFor(() => { expect(screen.getByRole('textbox', { name: 'Calendar link' })).not.toHaveValue(first); });
		expect(server.calendarToken).not.toBeNull();

		await user.click(screen.getByRole('button', { name: 'Turn off' }));
		expect(await screen.findByText('The link is off. Calendars using it show nothing new.')).toBeInTheDocument();
		expect(screen.queryByRole('textbox', { name: 'Calendar link' })).toBeNull();
		expect(screen.getByRole('button', { name: 'Make a new link' })).toHaveFocus();
		expect(server.calendarToken).toBeNull();
	});

	it('shows nothing about calendars when signed out, and says what went wrong', async () => {
		const user = userEvent.setup();
		const server = new FakeServer();
		const signedOut = fakeBackend(server, null);
		const { unmount } = render(<Board cloud={signedOut} />);
		await user.click(screen.getByRole('button', { name: /^Sync and backup/ }));
		expect(screen.queryByRole('button', { name: 'Get calendar link' })).toBeNull();
		unmount();

		const backend = fakeBackend(server);
		backend.calendarFeed.mockRejectedValueOnce(new Error('Network down.'));
		render(<Board cloud={backend} />);
		await user.click(screen.getByRole('button', { name: /^Sync and backup/ }));
		await user.click(await screen.findByRole('button', { name: 'Get calendar link' }));
		expect(await screen.findByRole('alert')).toHaveTextContent('Network down.');
		expect(screen.getByRole('button', { name: 'Get calendar link' })).toBeInTheDocument();
	});
});
