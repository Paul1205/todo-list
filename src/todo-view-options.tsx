import { memo, type ReactNode } from 'react';
import { Icon } from './icons';
import { SORTS, SORT_LABELS, isSort, type Sort } from './todos';

interface TodoViewOptionsProps {
	sort: Sort;
	setSort: (sort: Sort) => void;
	/** Every tag in use. The tag picker only appears once there is at least one. */
	tags: string[];
	tag: string | null;
	setTag: (tag: string | null) => void;
	/** Extra controls at the end of the row. */
	children?: ReactNode;
}

/** How the list is ordered, and which tag it shows. */
export const TodoViewOptions = memo(function TodoViewOptions({ sort, setSort, tags, tag, setTag, children }: TodoViewOptionsProps) {
	return (
		<div className="ViewOptions">
			<label className={`Field${sort === 'manual' ? '' : ' hasValue'}`}>
				<Icon name="sort" width={15} height={15} />
				<span className="Field-label">Sort</span>
				<select aria-label="Sort by" value={sort} onChange={(event) => { if (isSort(event.target.value)) setSort(event.target.value); }}>
					{SORTS.map((option) => (
						<option key={option} value={option}>{SORT_LABELS[option]}</option>
					))}
				</select>
			</label>
			{tags.length > 0 && (
				<label className={`Field${tag === null ? '' : ' hasValue'}`}>
					<Icon name="tag" width={15} height={15} />
					<select aria-label="Tag" value={tag ?? ''} onChange={(event) => { setTag(event.target.value || null); }}>
						<option value="">All tags</option>
						{tags.map((option) => (
							<option key={option} value={option}>#{option}</option>
						))}
					</select>
				</label>
			)}
			{children}
		</div>
	);
});
