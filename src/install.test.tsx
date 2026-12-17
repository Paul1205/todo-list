import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Board } from './board';
import { isIos } from './use-install';

function menu() {
	return screen.getByRole('dialog', { name: 'Backup and reminders' });
}

function installSection() {
	return within(menu()).queryByRole('region', { name: 'Install app' });
}

/** Chrome offering to install, as it does once the app qualifies. */
function offerInstall(outcome: 'accepted' | 'dismissed') {
	const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
		prompt: vi.fn(() => Promise.resolve()),
		userChoice: Promise.resolve({ outcome }),
	});
	act(() => { window.dispatchEvent(event); });
	return event;
}

beforeEach(() => {
	localStorage.clear();
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

describe('installing the app', () => {
	it('shows the browser’s install prompt from the menu, instead of the browser’s own bar', async () => {
		const user = userEvent.setup();
		render(<Board />);
		const event = offerInstall('accepted');
		expect(event.defaultPrevented).toBe(true);

		await user.click(screen.getByRole('button', { name: 'Backup and reminders' }));
		await user.click(within(menu()).getByRole('button', { name: 'Install app' }));
		expect(event.prompt).toHaveBeenCalledOnce();
		expect(await screen.findByText('Installing the app.')).toBeInTheDocument();

		// Installed: the section goes.
		act(() => { window.dispatchEvent(new Event('appinstalled')); });
		expect(installSection()).not.toBeInTheDocument();
	});

	it('says how to install it when the browser offers no prompt', async () => {
		const user = userEvent.setup();
		render(<Board />);
		await user.click(screen.getByRole('button', { name: 'Backup and reminders' }));
		expect(installSection()).toHaveTextContent('Use your browser\'s menu');
		expect(within(menu()).queryByRole('button', { name: 'Install app' })).not.toBeInTheDocument();
	});

	it('gives the Share → Add to Home Screen steps on iPhone and iPad', async () => {
		vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 Version/18.2 Mobile/15E148 Safari/604.1');
		const user = userEvent.setup();
		render(<Board />);
		await user.click(screen.getByRole('button', { name: 'Backup and reminders' }));
		expect(installSection()).toHaveTextContent('In Safari, tap Share, then Add to Home Screen.');
	});

	it('is not offered in the installed app', async () => {
		vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
			matches: query === '(display-mode: standalone)',
			media: query,
			onchange: null,
			addEventListener: vi.fn(),
			removeEventListener: vi.fn(),
			dispatchEvent: vi.fn(() => false),
		}) as unknown as MediaQueryList);
		const user = userEvent.setup();
		render(<Board />);
		await user.click(screen.getByRole('button', { name: 'Backup and reminders' }));
		expect(installSection()).not.toBeInTheDocument();
	});

	it('tells iPads apart from Macs by their touch screen', () => {
		const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.2 Safari/605.1.15';
		expect(isIos(mac, 5)).toBe(true);
		expect(isIos(mac, 0)).toBe(false);
		expect(isIos('Mozilla/5.0 (Linux; Android 15) Chrome/131 Mobile', 5)).toBe(false);
	});
});
