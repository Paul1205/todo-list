import { memo, useEffect, useId, useRef, useState, type SubmitEvent } from 'react';
import { Icon } from './icons';
import type { CloudSync, SyncStatus } from './use-cloud-sync';

const STATUS_TEXT: Record<SyncStatus, string> = {
	idle: '',
	syncing: 'Saving…',
	synced: 'All changes saved to your account.',
	offline: 'Offline. Your changes are kept on this device and will sync when you are back online.',
	error: 'Could not sync.',
};

const SUMMARY_STATE: Record<SyncStatus, string> = {
	idle: 'On',
	syncing: 'Saving…',
	synced: 'On',
	offline: 'Offline',
	error: 'Error',
};

/** Codes are 6 digits by default; Supabase can be set to send up to 10. */
const CODE = /^\d{6,10}$/;

type Step = { name: 'email' } | { name: 'code'; email: string };

function messageOf(error: unknown): string {
	return error instanceof Error && error.message ? error.message : 'Something went wrong. Try again.';
}

export const SyncPanel = memo(function SyncPanel({ cloud }: { cloud: CloudSync }) {
	const { user, status } = cloud;
	const [step, setStep] = useState<Step>({ name: 'email' });
	const [email, setEmail] = useState('');
	const [code, setCode] = useState('');
	const [busy, setBusy] = useState(false);
	const [problem, setProblem] = useState<string | null>(null);
	// Deleting the account asks once more before it happens.
	const [confirmingDelete, setConfirmingDelete] = useState(false);
	const deleteHintId = useId();
	const deleteStartRef = useRef<HTMLButtonElement>(null);
	// After "Keep account", focus goes back to the button that opened the question.
	const refocusDeleteStart = useRef(false);
	useEffect(() => {
		if (!confirmingDelete && refocusDeleteStart.current) {
			refocusDeleteStart.current = false;
			deleteStartRef.current?.focus();
		}
	}, [confirmingDelete]);
	const problemId = useId();
	const hintId = useId();
	const headingId = useId();

	// Still checking for a saved session: show nothing rather than a sign-in form that flickers away.
	if (user === undefined) return null;

	const attempt = async (task: () => Promise<void>) => {
		setBusy(true);
		setProblem(null);
		try {
			await task();
		} catch (error) {
			setProblem(messageOf(error));
		} finally {
			setBusy(false);
		}
	};

	const sendEmail = (event: SubmitEvent<HTMLFormElement>) => {
		event.preventDefault();
		const address = email.trim();
		void attempt(async () => {
			await cloud.sendSignInEmail(address);
			setStep({ name: 'code', email: address });
			setCode('');
		});
	};

	const submitCode = (event: SubmitEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (step.name !== 'code') return;
		const digits = code.replace(/\s/g, '');
		if (!CODE.test(digits)) {
			setProblem('Enter the code from the email: 6 digits, numbers only.');
			return;
		}
		void attempt(async () => {
			await cloud.verifyCode(step.email, digits);
			setStep({ name: 'email' });
		});
	};

	const deleteAccount = () => {
		void attempt(async () => {
			await cloud.deleteAccount();
			setConfirmingDelete(false);
			setStep({ name: 'email' });
		});
	};

	const signOut = () => {
		void attempt(async () => {
			await cloud.signOut();
			setStep({ name: 'email' });
		});
	};

	return (
		<section className="MenuSection" aria-labelledby={headingId}>
			<h2 className="MenuSection-heading" id={headingId}>
				<Icon name="cloud" width={16} height={16} />
				Sync
				{user && <span className="SyncPanel-state" data-status={status}>{SUMMARY_STATE[status]}</span>}
			</h2>
				<div className="MenuSection-body">
					{user ? (
						<>
							<p className="BackupPanel-text">
								Signed in as <strong>{user.email ?? 'your account'}</strong>. Your todos are saved to your account and
								stay in step on every device where you sign in.
							</p>
							<p className="BackupPanel-text" role="status">
								{status === 'error' && cloud.error ? `${STATUS_TEXT.error} ${cloud.error}` : STATUS_TEXT[status]}
							</p>
							<div className="BackupPanel-actions">
								{/* aria-disabled, not disabled, while syncing: a disabled button drops keyboard focus to the
								    page, which strands keyboard users (and Esc) outside the menu. */}
								<button
									type="button"
									className="Button Button--ghost Button--small"
									onClick={() => { if (status !== 'syncing') cloud.syncNow(); }}
									disabled={busy}
									aria-disabled={status === 'syncing'}
								>
									Sync now
								</button>
								<button type="button" className="Button Button--ghost Button--small" onClick={signOut} disabled={busy} aria-describedby={hintId}>
									Sign out
								</button>
							</div>
							<p className="BackupPanel-hint" id={hintId}>Signing out removes the list from this device. It stays in your account.</p>
							{confirmingDelete ? (
								<div className="DangerZone" role="group" aria-labelledby={deleteHintId}>
									<p className="BackupPanel-text" id={deleteHintId}>
										<strong>Delete your account and the list saved in it?</strong> This cannot be undone. This device keeps
										its copy of the list; other devices keep theirs and stop syncing.
									</p>
									<div className="BackupPanel-actions">
										<button type="button" className="Button Button--danger Button--small" onClick={deleteAccount} disabled={busy}>
											Delete account
										</button>
										<button type="button" className="Button Button--ghost Button--small" onClick={() => { refocusDeleteStart.current = true; setConfirmingDelete(false); }} disabled={busy} autoFocus>
											Keep account
										</button>
									</div>
								</div>
							) : (
								<button ref={deleteStartRef} type="button" className="Button Button--ghost Button--small DangerZone-start" onClick={() => { setConfirmingDelete(true); setProblem(null); }}>
									Delete account…
								</button>
							)}
						</>
					) : step.name === 'email' ? (
						<>
						{cloud.notice && <p className="BackupPanel-text SyncPanel-notice" role="status">{cloud.notice}</p>}
						<form className="SyncPanel-form" onSubmit={sendEmail} aria-describedby={hintId}>
							<p className="BackupPanel-text" id={hintId}>
								Sign in to save your todos to your account and use them on all your devices. The todos on this device
								are added to your account.
							</p>
							<div className="SyncPanel-row">
								<input
									type="email"
									className="SyncPanel-input"
									required
									autoComplete="email"
									placeholder="you@example.com"
									value={email}
									onChange={(event) => { setEmail(event.target.value); }}
									aria-label="Email"
									aria-describedby={problem ? problemId : undefined}
								/>
								<button type="submit" className="Button Button--primary Button--small" disabled={busy}>
									Email me a sign-in link
								</button>
							</div>
						</form>
						</>
					) : (
						<form className="SyncPanel-form" onSubmit={submitCode}>
							<p className="BackupPanel-text" id={hintId}>
								We sent an email to <strong>{step.email}</strong>. Open its link on this device, or enter its code here
								(handy in the installed app, where links open in the browser instead).
							</p>
							<div className="SyncPanel-row">
								<input
									type="text"
									className="SyncPanel-input"
									inputMode="numeric"
									autoComplete="one-time-code"
									maxLength={12}
									value={code}
									onChange={(event) => { setCode(event.target.value); }}
									aria-label="Code from the email"
									aria-describedby={problem ? `${hintId} ${problemId}` : hintId}
								/>
								<button type="submit" className="Button Button--primary Button--small" disabled={busy}>
									Sign in
								</button>
							</div>
							<button
								type="button"
								className="Button Button--ghost Button--small"
								onClick={() => { setStep({ name: 'email' }); setProblem(null); }}
							>
								Use a different email
							</button>
						</form>
					)}
					{problem && <p className="BackupPanel-error" id={problemId} role="alert">{problem}</p>}
				</div>
		</section>
	);
});
