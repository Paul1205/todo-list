import { ListHost } from './list-host';
import { UpdateToast } from './update-toast';
import { cloudConfig, supabaseBackend } from './cloud';

// Sync is on only when the build was given a Supabase project (see README). Testing the
// variable directly lets the build leave the Supabase library out entirely when it is not set.
const config = import.meta.env.VITE_SUPABASE_URL ? cloudConfig() : null;
const cloud = config ? supabaseBackend(config) : null;

export function App() {
	return (
		<main className="App">
			<ListHost cloud={cloud} />
			<UpdateToast />
		</main>
	);
}
