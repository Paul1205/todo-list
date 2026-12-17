import { useId } from 'react';
import { Icon } from './icons';
import { useInstall } from './use-install';

/** The menu section that installs the app, or says how; hidden once it is installed. */
export function InstallPanel({ announce }: { announce: (message: string) => void }) {
	const headingId = useId();
	const { state, install } = useInstall();
	if (state === 'installed') return null;

	return (
		<section className="MenuSection" aria-labelledby={headingId}>
			<h2 className="MenuSection-heading" id={headingId}>
				<Icon name="download" width={16} height={16} />
				Install app
			</h2>
			<div className="MenuSection-body">
				<p className="BackupPanel-text">
					Installed, it opens in its own window from your home screen or dock, and works offline.
				</p>
				{state === 'prompt' && (
					<div className="BackupPanel-actions">
						<button
							type="button"
							className="Button Button--ghost Button--small"
							onClick={() => {
								void install().then((accepted) => {
									if (accepted) announce('Installing the app.');
								});
							}}
						>
							<Icon name="download" width={15} height={15} />
							Install app
						</button>
					</div>
				)}
				{state === 'ios' && (
					<p className="BackupPanel-text">
						In Safari, tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>. Reminders while
						the app is closed need it opened from there.
					</p>
				)}
				{state === 'manual' && (
					<p className="BackupPanel-text">
						Use your browser's menu: in Chrome or Edge, <strong>Install app</strong> (on Android:
						<strong> ⋮ → Install app</strong> or <strong>Add to Home screen</strong>). Firefox on a computer cannot install it.
					</p>
				)}
			</div>
		</section>
	);
}
