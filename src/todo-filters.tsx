import { memo } from 'react';
import { FILTERS, type Filter } from './todos';

interface TodoFiltersProps {
	filter: Filter;
	setFilter: (filter: Filter) => void;
	/** Shown next to a filter's name when above zero. */
	counts?: Partial<Record<Filter, number>>;
}

export const TodoFilters = memo(function TodoFilters({ filter, setFilter, counts = {} }: TodoFiltersProps) {
	return (
		<div className="TodoFilters" role="group" aria-label="Show">
			{FILTERS.map((option) => (
				<button
					key={option}
					type="button"
					className="Segment"
					aria-pressed={option === filter}
					onClick={() => { setFilter(option); }}
				>
					{option}
					{(counts[option] ?? 0) > 0 && <span className="Segment-count">{counts[option]}</span>}
				</button>
			))}
		</div>
	);
});
