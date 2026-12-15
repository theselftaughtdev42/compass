import type { App } from 'obsidian';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TFile, TFolder } from '../test-support/obsidian';
import { collectMainNotes, isInMainNotesFolder } from './vault-notes';

interface FakeCache {
	frontmatter?: Record<string, unknown>;
	headings?: { heading: string; level: number }[];
}

/** A fake app over a vault with a `Main` folder (holding a `Sub` folder) and `Other` at the root. */
function setup() {
	const a = new TFile('Main/1-A.md');
	const b = new TFile('Main/Sub/1a-B.md');
	const image = new TFile('Main/pic.png');
	const other = new TFile('Other/2-C.md');
	const sub = new TFolder('Main/Sub', [b]);
	const main = new TFolder('Main', [a, image, sub]);
	const root = new TFolder('', [main, new TFolder('Other', [other])]);
	const caches = new Map<unknown, FakeCache>();
	const resolvedListeners = new Set<() => void>();
	const app = {
		vault: {
			getRoot: () => root,
			getFolderByPath: (path: string) => (path === 'Main' ? main : null),
		},
		metadataCache: {
			getFileCache: (file: unknown) => caches.get(file) ?? null,
			on: (name: string, cb: () => void) => {
				expect(name).toBe('resolved');
				resolvedListeners.add(cb);
				return cb;
			},
			offref: (ref: () => void) => resolvedListeners.delete(ref),
		},
	};
	const resolve = () => [...resolvedListeners].forEach((cb) => cb());
	return { app: app as unknown as App, files: { a, b, image, other }, caches, resolvedListeners, resolve };
}

beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal('window', {
		setTimeout: (cb: () => void, ms: number) => setTimeout(cb, ms),
		clearTimeout: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
	});
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('collectMainNotes', () => {
	it('reads nothing with no folder set', async () => {
		const { app } = setup();
		expect(await collectMainNotes(app, '')).toEqual([]);
	});

	it('is null when the folder does not exist', async () => {
		const { app } = setup();
		expect(await collectMainNotes(app, 'Missing')).toBeNull();
	});

	it('collects markdown files at any depth with their previous link and first heading', async () => {
		const { app, files, caches } = setup();
		caches.set(files.a, {
			frontmatter: { previous: '[[1-Z]]' },
			headings: [
				{ heading: '  A  ', level: 2 },
				{ heading: 'Later', level: 1 },
			],
		});
		caches.set(files.b, {});
		expect(await collectMainNotes(app, 'Main')).toEqual([
			{ path: 'Main/1-A.md', basename: '1-A', previous: '[[1-Z]]', heading: { text: 'A', level: 2 } },
			{ path: 'Main/Sub/1a-B.md', basename: '1a-B', previous: undefined, heading: null },
		]);
	});

	it('walks the whole vault when the folder is the vault root', async () => {
		const { app, files, caches } = setup();
		for (const file of Object.values(files)) caches.set(file, {});
		const notes = await collectMainNotes(app, '/');
		expect(notes?.map((n) => n.path)).toEqual(['Main/1-A.md', 'Main/Sub/1a-B.md', 'Other/2-C.md']);
	});

	it('waits for the metadata cache to resolve when a note is not indexed yet', async () => {
		const { app, files, caches, resolvedListeners, resolve } = setup();
		caches.set(files.a, {});
		let notes: unknown = undefined;
		const pending = collectMainNotes(app, 'Main').then((result) => (notes = result));
		await vi.advanceTimersByTimeAsync(0);
		expect(notes).toBeUndefined();
		expect(resolvedListeners.size).toBe(1);

		caches.set(files.b, { frontmatter: { previous: '1-A' } });
		resolve();
		await pending;
		expect(resolvedListeners.size).toBe(0);
		expect(notes).toContainEqual(expect.objectContaining({ basename: '1a-B', previous: '1-A' }));
		expect(vi.getTimerCount()).toBe(0);
	});

	it('lints with what it has if the cache does not resolve in time', async () => {
		const { app, files, caches, resolvedListeners } = setup();
		caches.set(files.a, {});
		const pending = collectMainNotes(app, 'Main');
		await vi.advanceTimersByTimeAsync(3000);
		const notes = await pending;
		expect(resolvedListeners.size).toBe(0);
		expect(notes?.map((n) => n.basename)).toEqual(['1-A', '1a-B']);
	});
});

describe('isInMainNotesFolder', () => {
	it('goes by the file path', () => {
		const { files } = setup();
		expect(isInMainNotesFolder(files.b as never, 'Main')).toBe(true);
		expect(isInMainNotesFolder(files.other as never, 'Main')).toBe(false);
	});
});
