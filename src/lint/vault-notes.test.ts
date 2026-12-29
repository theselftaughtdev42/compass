import type { App } from 'obsidian';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TFile, TFolder } from '../tests/support/obsidian';
import { collectMainNotes, mainNoteFiles, mainNotesFolderProblem, sleepingFolderProblem } from './vault-notes';

interface FakeCache {
	frontmatter?: Record<string, unknown>;
	headings?: { heading: string; level: number }[];
}

/** The folder settings, with no Sleeping folder unless given. */
const folders = (mainNotesFolder: string, sleepingFolder = '') => ({ mainNotesFolder, sleepingFolder });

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
	const listeners = { changed: new Set<(file?: TFile) => void>(), resolved: new Set<(file?: TFile) => void>() };
	const deleted = new Set<TFile>();
	const app = {
		vault: {
			getRoot: () => root,
			getFolderByPath: (path: string) => (path === 'Main' ? main : null),
			getFileByPath: (path: string) => [a, b, image, other].find((f) => f.path === path && !deleted.has(f)) ?? null,
		},
		metadataCache: {
			getFileCache: (file: unknown) => caches.get(file) ?? null,
			on: (name: keyof typeof listeners, cb: (file?: TFile) => void) => {
				listeners[name].add(cb);
				return cb;
			},
			offref: (ref: (file?: TFile) => void) => {
				listeners.changed.delete(ref);
				listeners.resolved.delete(ref);
			},
		},
	};
	const fire = (name: keyof typeof listeners, file?: TFile) => [...listeners[name]].forEach((cb) => cb(file));
	const listenerCount = () => listeners.changed.size + listeners.resolved.size;
	return { app: app as unknown as App, files: { a, b, image, other }, caches, deleted, listenerCount, fire };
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
		expect(await collectMainNotes(app, folders(''))).toEqual([]);
	});

	it('is null when the folder does not exist', async () => {
		const { app } = setup();
		expect(await collectMainNotes(app, folders('Missing'))).toBeNull();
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
		expect(await collectMainNotes(app, folders('Main'))).toEqual([
			{ path: 'Main/1-A.md', basename: '1-A', previous: '[[1-Z]]', heading: { text: 'A', level: 2 } },
			{ path: 'Main/Sub/1a-B.md', inSubfolder: true, basename: '1a-B', previous: undefined, heading: null },
		]);
	});

	it('walks the whole vault when the folder is the vault root', async () => {
		const { app, files, caches } = setup();
		for (const file of Object.values(files)) caches.set(file, {});
		const notes = await collectMainNotes(app, folders('/'));
		expect(notes?.map((n) => n.path)).toEqual(['Main/1-A.md', 'Main/Sub/1a-B.md', 'Other/2-C.md']);
		expect(notes?.every((n) => n.inSubfolder)).toBe(true);
	});

	it('leaves out sleeping notes, without waiting for them to be indexed', async () => {
		const { app, files, caches, listenerCount } = setup();
		caches.set(files.a, {});
		caches.set(files.other, {});
		const paths = async (main: string, sleeping: string) =>
			(await collectMainNotes(app, folders(main, sleeping)))?.map((n) => n.path);
		expect(await paths('Main', 'Main/Sub')).toEqual(['Main/1-A.md']);
		expect(await paths('/', 'Main')).toEqual(['Other/2-C.md']);
		expect(listenerCount()).toBe(0);
	});

	it('leaves nothing out when both folders are the same', async () => {
		const { app, files, caches } = setup();
		for (const file of Object.values(files)) caches.set(file, {});
		const notes = await collectMainNotes(app, folders('Main', 'Main'));
		expect(notes?.map((n) => n.path)).toEqual(['Main/1-A.md', 'Main/Sub/1a-B.md']);
	});

	it('waits until every note is indexed, not just the next batch', async () => {
		const { app, files, caches, listenerCount, fire } = setup();
		let notes: unknown = undefined;
		const pending = collectMainNotes(app, folders('Main')).then((result) => (notes = result));
		await vi.advanceTimersByTimeAsync(0);
		expect(notes).toBeUndefined();

		// A batch resolves with one note still not indexed: keep waiting.
		caches.set(files.a, {});
		fire('changed', files.a);
		fire('resolved');
		await vi.advanceTimersByTimeAsync(0);
		expect(notes).toBeUndefined();

		caches.set(files.b, { frontmatter: { previous: '1-A' } });
		fire('changed', files.b);
		await pending;
		expect(listenerCount()).toBe(0);
		expect(notes).toContainEqual(expect.objectContaining({ basename: '1a-B', previous: '1-A' }));
		expect(vi.getTimerCount()).toBe(0);
	});

	it('stops waiting for a note deleted before it was indexed', async () => {
		const { app, files, caches, deleted, listenerCount, fire } = setup();
		caches.set(files.a, {});
		let notes: unknown = undefined;
		const pending = collectMainNotes(app, folders('Main')).then((result) => (notes = result));
		await vi.advanceTimersByTimeAsync(0);
		expect(notes).toBeUndefined();

		deleted.add(files.b);
		fire('resolved');
		await pending;
		expect(listenerCount()).toBe(0);
		expect(vi.getTimerCount()).toBe(0);
	});

	it('waits as long as the cache goes on indexing', async () => {
		const { app, files, caches, listenerCount, fire } = setup();
		let notes: unknown = undefined;
		const pending = collectMainNotes(app, folders('Main')).then((result) => (notes = result));
		await vi.advanceTimersByTimeAsync(2000);
		caches.set(files.a, {});
		fire('changed', files.a);
		await vi.advanceTimersByTimeAsync(2999);
		expect(notes).toBeUndefined();
		await vi.advanceTimersByTimeAsync(1);
		await pending;
		expect(listenerCount()).toBe(0);
		expect(notes).toHaveLength(2);
	});

	it('lints with what it has if the cache does not index every note in time', async () => {
		const { app, files, caches, listenerCount } = setup();
		caches.set(files.a, {});
		const pending = collectMainNotes(app, folders('Main'));
		await vi.advanceTimersByTimeAsync(3000);
		const notes = await pending;
		expect(listenerCount()).toBe(0);
		expect(notes?.map((n) => n.basename)).toEqual(['1-A', '1a-B']);
	});
});

describe('mainNoteFiles', () => {
	it('lists only markdown files at the top level of the folder', () => {
		const { app } = setup();
		expect(mainNoteFiles(app, folders('Main'))?.map((f) => f.path)).toEqual(['Main/1-A.md']);
		expect(mainNoteFiles(app, folders('/'))).toEqual([]);
		expect(mainNoteFiles(app, folders('Missing'))).toBeNull();
		expect(mainNoteFiles(app, folders(''))).toEqual([]);
	});
});

describe('mainNotesFolderProblem', () => {
	it('asks for a folder when none is set', () => {
		expect(mainNotesFolderProblem(setup().app, '')).toBe('Set the main notes folder in Compass settings first');
	});

	it('names a folder that does not exist', () => {
		expect(mainNotesFolderProblem(setup().app, 'Gone')).toBe('Main notes folder not found: "Gone"');
	});

	it('is null for a folder that exists, or the vault root', () => {
		const { app } = setup();
		expect(mainNotesFolderProblem(app, 'Main')).toBeNull();
		expect(mainNotesFolderProblem(app, '/')).toBeNull();
	});
});

describe('sleepingFolderProblem', () => {
	it.each([
		['', 'Set the Sleeping folder in Compass settings first'],
		['Gone', 'Sleeping folder not found: "Gone"'],
		['Main', "The Sleeping folder can't be the main notes folder: change one in Compass settings"],
		['/', null],
	])('for %j is %j', (sleeping, problem) => {
		expect(sleepingFolderProblem(setup().app, folders('Main', sleeping))).toBe(problem);
	});

	it('is null with no main notes folder set', () => {
		expect(sleepingFolderProblem(setup().app, folders('', 'Main'))).toBeNull();
	});
});
