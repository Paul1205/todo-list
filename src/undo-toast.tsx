import { memo } from 'react';
import { Icon } from './icons';

interface UndoToastProps {
	undo: { message: string } | null;
	onUndo: () => void;
	onDismiss: () => void;
}

/** "Deleted … Undo" banner. Its live region stays mounted so screen readers announce each new message. */
export const UndoToast = memo(function UndoToast({ undo, onUndo, onDismiss }: UndoToastProps) {
	return (
		<div className="ToastRegion" role="status" aria-live="polite">
			{undo && (
				<div className="Toast" key={undo.message}>
					<span className="Toast-message">{undo.message}</span>
					<button type="button" className="Toast-undo" onClick={onUndo}>Undo</button>
					<button type="button" className="Toast-close" aria-label="Dismiss" onClick={onDismiss}>
						<Icon name="x" width={14} height={14} />
					</button>
				</div>
			)}
		</div>
	);
});
