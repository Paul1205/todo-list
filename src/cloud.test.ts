import { describe, expect, it } from 'vitest';
import { projectUrl } from './cloud';

describe('projectUrl', () => {
	it('keeps a plain project address', () => {
		expect(projectUrl('https://abcdefgh.supabase.co')).toBe('https://abcdefgh.supabase.co');
	});

	it('drops a trailing slash, a path and surrounding spaces', () => {
		expect(projectUrl(' https://abcdefgh.supabase.co/ ')).toBe('https://abcdefgh.supabase.co');
		expect(projectUrl('https://abcdefgh.supabase.co/rest/v1/')).toBe('https://abcdefgh.supabase.co');
		expect(projectUrl('https://abcdefgh.supabase.co/auth/v1?x=1#y')).toBe(
			'https://abcdefgh.supabase.co',
		);
	});

	it('turns a dashboard link into the project address', () => {
		expect(projectUrl('https://supabase.com/dashboard/project/abcdefgh/settings/api')).toBe(
			'https://abcdefgh.supabase.co',
		);
	});

	it('keeps a local address with its port', () => {
		expect(projectUrl('http://127.0.0.1:54321/')).toBe('http://127.0.0.1:54321');
	});

	it('rejects something that is not a web address', () => {
		expect(projectUrl('abcdefgh.supabase.co')).toBeNull();
		expect(projectUrl('ftp://abcdefgh.supabase.co')).toBeNull();
		expect(projectUrl('')).toBeNull();
	});
});
