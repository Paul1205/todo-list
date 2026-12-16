import { memo, useId, useRef, useState } from 'react';
import { Icon } from './icons';
import type { CalendarAction, CloudBackend } from './cloud';

type State =
	/** Not asked yet: nothing is fetched until the person wants the link. */
	| { name: 'idle' }
	| { name: 'busy' }
	| { name: 'shown'; link: string | null }
	| { name: 'confirm-new'; link: string };

/**
 * The calendar feed: a private link that calendar apps subscribe to, which shows the dated todos
 * in them (supabase/functions/calendar-feed). Shown to signed-in users.
 */
export const CalendarPanel = memo(function CalendarPanel({ backend, announce }: { backend: CloudBackend; announce: (message: string) => void }) {
	const headingId = useId();
	const hintId = useId();
	const [state, setState] = useState<State>({ name: 'idle' });
	const [error, setError] = useState<string | null>(null);
	const newLinkRef = useRef<HTMLButtonElement>(null);

	const run = async (action: CalendarAction, done?: string) => {
		setState({ name: 'busy' });
		setError(null);
		try {
			// The first time, make a link if there is none yet: that is what the person asked for.
			let link = await backend.calendarFeed(action);
			if (action === 'get' && link === null) link = await backend.calendarFeed('new');
			setState({ name: 'shown', link });
			if (done) announce(done);
		} catch (caught) {
			setError(caught instanceof Error ? caught.message : 'Something went wrong.');
			setState({ name: 'idle' });
		}
	};

	const copy = async (link: string) => {
		try {
			await navigator.clipboard.writeText(link);
			announce('Calendar link copied.');
		} catch {
			announce('Could not copy. Select the link and copy it.');
		}
	};

	return (
		<section className="MenuSection" aria-labelledby={headingId}>
			<h2 className="MenuSection-heading" id={headingId}>
				<Icon name="calendar" width={16} height={16} />
				Calendar
			</h2>
			<div className="MenuSection-body">
				<p className="BackupPanel-text" id={hintId}>
					See your dated tasks in Google Calendar, Apple Calendar or Outlook, through a private link
					they subscribe to. Anyone with the link can see those tasks.
				</p>
				{(state.name === 'idle' || state.name === 'busy') && (
					<div className="BackupPanel-actions">
						<button
							type="button"
							className="Button Button--ghost Button--small"
							aria-disabled={state.name === 'busy'}
							onClick={() => { if (state.name !== 'busy') void run('get'); }}
						>
							<Icon name="calendar" width={15} height={15} />
							{state.name === 'busy' ? 'Getting link…' : 'Get calendar link'}
						</button>
					</div>
				)}
				{state.name === 'shown' && state.link === null && (
					<p className="BackupPanel-hint" role="status">The link is off. Calendars using it show nothing new.</p>
				)}
				{(state.name === 'shown' || state.name === 'confirm-new') && state.link !== null && (
					<>
						<input
							className="SyncPanel-input CalendarPanel-link"
							readOnly
							// The button that asked for it is gone: keyboard focus goes to the link.
							autoFocus
							value={state.link}
							aria-label="Calendar link"
							aria-describedby={hintId}
							onFocus={(event) => { event.currentTarget.select(); }}
						/>
						<p className="BackupPanel-hint">
							Google Calendar: Other calendars → + → From URL. Apple Calendar: File → New Calendar
							Subscription. Outlook: Add calendar → Subscribe from web. Calendars check it every few
							hours.
						</p>
						<div className="BackupPanel-actions">
							<button type="button" className="Button Button--ghost Button--small" onClick={() => { void copy(state.link ?? ''); }}>
								Copy link
							</button>
							<button
								ref={newLinkRef}
								type="button"
								className="Button Button--ghost Button--small"
								aria-expanded={state.name === 'confirm-new'}
								onClick={() => { setState({ name: 'confirm-new', link: state.link ?? '' }); }}
							>
								New link…
							</button>
							<button type="button" className="Button Button--ghost Button--small" onClick={() => { void run('off', 'Calendar link turned off.'); }}>
								Turn off
							</button>
						</div>
						{state.name === 'confirm-new' && (
							<div className="DangerZone" role="group" aria-labelledby={`${headingId}-new`}>
								<p className="BackupPanel-text" id={`${headingId}-new`}>The old link stops working: calendars using it need the new one.</p>
								<div className="BackupPanel-actions">
									<button type="button" className="Button Button--primary Button--small" onClick={() => { void run('new', 'New calendar link made.'); }}>
										Make new link
									</button>
									<button
										type="button"
										className="Button Button--ghost Button--small"
										autoFocus
										onClick={() => {
											setState({ name: 'shown', link: state.link });
											newLinkRef.current?.focus();
										}}
									>
										Cancel
									</button>
								</div>
							</div>
						)}
					</>
				)}
				{state.name === 'shown' && state.link === null && (
					<div className="BackupPanel-actions">
						<button type="button" className="Button Button--ghost Button--small" autoFocus onClick={() => { void run('new', 'New calendar link made.'); }}>
							Make a new link
						</button>
					</div>
				)}
				{error && <p className="BackupPanel-error" role="alert">{error}</p>}
			</div>
		</section>
	);
});
