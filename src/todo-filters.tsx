import { memo } from 'react';
import { FILTERS, type Filter } from './todos';

interface TodoFiltersProps {
	filter: Filter;
	setFilter: (filter: Filter) => void;
}

export const TodoFilters = memo(function TodoFilters({ filter, setFilter }: TodoFiltersProps) {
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
				</button>
			))}
		</div>
	);
});
