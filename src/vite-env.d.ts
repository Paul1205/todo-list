interface ImportMetaEnv {
	/** Supabase project URL, e.g. https://abcd.supabase.co. Sync is off without it. */
	readonly VITE_SUPABASE_URL?: string;
	/** Supabase anon (public) key or publishable key. Never the service-role key. */
	readonly VITE_SUPABASE_ANON_KEY?: string;
}
