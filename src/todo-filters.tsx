import { memo } from 'react';
import { FILTERS, type Filter } from './todos';

interface TodoFiltersProps {
	filter: Filter;
	setFilter: (filter: Filter) => void;
	completedTodos: number;
	clearCompleted: () => void;
}

export const TodoFilters = memo(function TodoFilters({ filter, setFilter, completedTodos, clearCompleted }: TodoFiltersProps) {
	return (
		<div className="TodoFilters">
			<div role="group" aria-label="Show">
				{FILTERS.map((option) => (
					<button
						key={option}
						type="button"
						aria-pressed={option === filter}
						onClick={() => { setFilter(option); }}
					>
						{option}
					</button>
				))}
			</div>
			<button type="button" onClick={clearCompleted} disabled={completedTodos === 0}>
				Clear completed
			</button>
		</div>
	);
});
