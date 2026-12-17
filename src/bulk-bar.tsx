import { memo, useId, useState, type SubmitEvent } from 'react';
import { Icon } from './icons';
import { normalizeTag } from './todos';

interface BulkBarProps {
	/** How many shown todos are selected, and how many are shown. */
	count: number;
	shown: number;
	selectAll: () => void;
	selectNone: () => void;
	complete: () => void;
	moveTo: (when: 'today' | 'tomorrow') => void;
	addTag: (tag: string) => void;
	/** Skips the selected repeating todos; left out when none of them repeat. */
	skip?: () => void;
	remove: () => void;
	done: () => void;
}

/** What can be done to the selected todos. */
export const BulkBar = memo(function BulkBar({ count, shown, selectAll, selectNone, complete, moveTo, addTag, skip, remove, done }: BulkBarProps) {
	const [tag, setTag] = useState('');
	const tagId = useId();
	const none = count === 0;

	const submitTag = (event: SubmitEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (!normalizeTag(tag) || none) return;
		addTag(tag);
		setTag('');
	};

	return (
		<div className="BulkBar" role="toolbar" aria-label="Selected todos">
			<div className="BulkBar-row">
				<span className="BulkBar-count" aria-live="polite">{count} selected</span>
				<button type="button" className="Button Button--ghost Button--small" onClick={count === shown ? selectNone : selectAll} disabled={shown === 0}>
					{count === shown && shown > 0 ? 'Select none' : 'Select all'}
				</button>
				<button type="button" className="Button Button--primary Button--small BulkBar-done" onClick={done}>
					Done
				</button>
			</div>
			<div className="BulkBar-row">
				<button type="button" className="Button Button--ghost Button--small" onClick={complete} disabled={none}>
					<Icon name="check" width={15} height={15} />
					Complete
				</button>
				<button type="button" className="Button Button--ghost Button--small" onClick={() => { moveTo('today'); }} disabled={none}>
					<Icon name="calendar" width={15} height={15} />
					Today
				</button>
				<button type="button" className="Button Button--ghost Button--small" onClick={() => { moveTo('tomorrow'); }} disabled={none}>
					Tomorrow
				</button>
				{skip && (
					<button type="button" className="Button Button--ghost Button--small" onClick={skip}>
						<Icon name="skip" width={15} height={15} />
						Skip
					</button>
				)}
				<form className="BulkBar-tag" onSubmit={submitTag}>
					<label htmlFor={tagId} className="sr-only">Tag to add</label>
					<Icon name="tag" width={15} height={15} />
					<input id={tagId} value={tag} onChange={(event) => { setTag(event.target.value); }} placeholder="tag" autoComplete="off" disabled={none} />
					<button type="submit" className="Button Button--ghost Button--small" disabled={none || !normalizeTag(tag)}>
						Add tag
					</button>
				</form>
				<button type="button" className="Button Button--ghost Button--small BulkBar-delete" onClick={remove} disabled={none}>
					<Icon name="trash" width={15} height={15} />
					Delete
				</button>
			</div>
		</div>
	);
});
