import { memo, type Ref } from 'react';
import { Icon } from './icons';

interface TodoSearchProps {
	query: string;
	setQuery: (query: string) => void;
	inputRef?: Ref<HTMLInputElement>;
}

export const TodoSearch = memo(function TodoSearch({ query, setQuery, inputRef }: TodoSearchProps) {
	return (
		<div className="Search" role="search">
			<Icon name="search" width={16} height={16} />
			<input
				ref={inputRef}
				type="search"
				value={query}
				onChange={(event) => { setQuery(event.target.value); }}
				onKeyDown={(event) => {
					if (event.key === 'Escape' && query) {
						event.preventDefault();
						setQuery('');
					}
				}}
				placeholder="Search"
				aria-label="Search todos"
				autoComplete="off"
			/>
			{query && (
				<button type="button" className="Search-clear" aria-label="Clear search" onClick={() => { setQuery(''); }}>
					<Icon name="x" width={14} height={14} />
				</button>
			)}
		</div>
	);
});
