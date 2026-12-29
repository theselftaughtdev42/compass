import type { App, Component } from 'obsidian';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { requestUrl, TAbstractFile, TFile, TFolder } from '../tests/support/obsidian';
import type { NoteIndex } from './note-index';
import { createNoteIndex, notesToIndex, readNote, readOtherNote, vaultIndexFolder, watchVault } from './create-note-index';

const FOLDERS = { mainNotesFolder: 'Main', sleepingFolder: 'Main/Asleep' };

/** An app over a small vault, whose files can be read and written. */
function setup() {
	const contents = new Map<string, string>();
	const file = (path: string, content = `Text of ${path}`) => {
		contents.set(path, content);
		return new TFile(path);
	};
	const asleep = new TFolder('Main/Asleep', [
		file('Main/Asleep/An idea.md'),
		new TFolder('Main/Asleep/Deep', [file('Main/Asleep/Deep/3-Not an ID.md')]),
		file('Main/Asleep/pic.png'),
	]);
	const main = new TFolder('Main', [
		file('Main/1-Topic.md'),
		file('Main/1a.md'),
		file('Main/pic.png'),
		new TFolder('Main/Inbox', [file('Main/Inbox/In.md')]),
		asleep,
	]);
	const root = new TFolder('', [main, file('Other.md')]);
	const find = (path: string, within: TAbstractFile = root): TAbstractFile | null => {
		if (within.path === path) return within;
		if (!(within instanceof TFolder)) return null;
		for (const child of within.children) {
			const found = find(path, child);
			if (found) return found;
		}
		return null;
	};
	const add = (folder: TFolder, child: TAbstractFile) => {
		folder.children.push(child);
		child.parent = folder;
	};
	const read = async (f: TFile) => {
		const content = contents.get(f.path);
		if (content === undefined) throw new Error('ENOENT');
		return content;
	};
	const getFolderByPath = (path: string) => {
		const found = find(path);
		return found instanceof TFolder ? found : null;
	};
	const app = {
		vault: {
			getRoot: () => root,
			getFolderByPath,
			getFileByPath: (path: string) => {
				const found = find(path);
				return found instanceof TFile ? found : null;
			},
			read,
			cachedRead: read,
			createFolder: async (path: string) => add(root, new TFolder(path)),
			create: async (path: string, content: string) =>
				add(getFolderByPath(path.slice(0, path.lastIndexOf('/')))!, file(path, content)),
			process: async (f: TFile, change: (content: string) => string) => contents.set(f.path, change(await read(f))),
		},
	} as unknown as App;
	return { app, contents, root };
}

describe('notesToIndex', () => {
	it('lists main notes by title without ID, and sleeping notes by name, and nothing else', () => {
		const { app } = setup();
		expect(notesToIndex(app, FOLDERS).map(({ path, title }) => [path, title])).toEqual([
			['Main/1-Topic.md', 'Topic'],
			['Main/1a.md', ''],
			['Main/Asleep/An idea.md', 'An idea'],
			['Main/Asleep/Deep/3-Not an ID.md', '3-Not an ID'],
		]);
	});

	it('lists no sleeping notes without a usable Sleeping folder', () => {
		const { app } = setup();
		for (const sleepingFolder of ['', 'Gone', 'Main']) {
			expect(notesToIndex(app, { ...FOLDERS, sleepingFolder }).map(({ path }) => path)).toEqual(['Main/1-Topic.md', 'Main/1a.md']);
		}
	});
});

describe('readNote', () => {
	it('reads main notes and sleeping notes only', async () => {
		const { app } = setup();
		const read = (path: string) => readNote(app, path, () => FOLDERS);
		expect(await read('Main/1a.md')).toBe('Text of Main/1a.md');
		expect(await read('Main/Asleep/An idea.md')).toBe('Text of Main/Asleep/An idea.md');
		for (const path of ['Main/Inbox/In.md', 'Other.md', 'Gone.md']) expect(await read(path)).toBeNull();
	});

	it('is null for a note that is moved while it is read, or fails to read', async () => {
		const { app, contents } = setup();
		const reading = readNote(app, 'Main/1a.md', () => FOLDERS);
		app.vault.getFileByPath('Main/1a.md')!.path = 'Private/1a.md';
		expect(await reading).toBeNull();
		contents.delete('Main/1-Topic.md');
		expect(await readNote(app, 'Main/1-Topic.md', () => FOLDERS)).toBeNull();
	});
});

describe('readOtherNote', () => {
	it('reads any note but a main note, titled by its whole name', async () => {
		const { app } = setup();
		const read = (path: string) => readOtherNote(app, path, () => FOLDERS);
		expect(await read('Other.md')).toEqual({ title: 'Other', content: 'Text of Other.md' });
		expect(await read('Main/Inbox/In.md')).toEqual({ title: 'In', content: 'Text of Main/Inbox/In.md' });
		for (const path of ['Main/1a.md', 'Main/pic.png', 'Gone.md']) expect(await read(path)).toBeNull();
	});

	it('is null for a note that is moved while it is read', async () => {
		const { app } = setup();
		const reading = readOtherNote(app, 'Other.md', () => FOLDERS);
		app.vault.getFileByPath('Other.md')!.path = 'Main/1b.md';
		expect(await reading).toBeNull();
	});
});

describe('vaultIndexFolder', () => {
	it('makes the folder when first needed, and lists, reads and changes its files', async () => {
		const { app, contents } = setup();
		const folder = vaultIndexFolder(app);
		expect(folder.list()).toEqual([]);
		await folder.create('a.json', 'one');
		await folder.create('b.json', 'two');
		await folder.create('note.md', 'mine');
		expect(folder.list().map(({ name }) => name)).toEqual(['a.json', 'b.json']);
		const version = () => folder.list()[0]?.version;
		const before = version();
		app.vault.getFileByPath('compass-embeddings/a.json')!.stat.mtime++;
		expect(version()).not.toBe(before);
		expect(await folder.update('a.json', (content) => `${content}!`)).toBe(true);
		expect(contents.get('compass-embeddings/a.json')).toBe('one!');
		expect(await folder.read('b.json')).toBe('two');
		expect(await folder.update('gone.json', () => '')).toBe(false);
		expect(await folder.read('gone.json')).toBe('');
	});
});

describe('watchVault', () => {
	it('tells the index of changes to main notes, sleeping notes and index files only', () => {
		const handlers = new Map<string, (file: TAbstractFile, oldPath?: string) => void>();
		const app = { vault: { on: (name: string, cb: () => void) => handlers.set(name, cb) } } as unknown as App;
		const index = { backOnline: vi.fn(), notesChanged: vi.fn(), noteRenamed: vi.fn(), indexFilesChanged: vi.fn() };
		const owner = { registerEvent: vi.fn(), registerDomEvent: vi.fn((_: unknown, name: string, cb: () => void) => handlers.set(name, cb)) };
		vi.stubGlobal('window', {});
		watchVault(app, owner as unknown as Component, index as unknown as NoteIndex, () => FOLDERS);
		vi.unstubAllGlobals();
		(handlers.get('online') as () => void)();
		expect(index.backOnline).toHaveBeenCalledTimes(1);
		expect(owner.registerEvent).toHaveBeenCalledTimes(4);

		for (const name of ['create', 'modify', 'delete']) handlers.get(name)!(new TFile('Main/1a.md'));
		for (const path of ['Main/pic.png', 'Main/Inbox/In.md', 'Other.md']) handlers.get('modify')!(new TFile(path));
		handlers.get('rename')!(new TFile('Main/Asleep/An idea.md'), 'Main/1b.md');
		handlers.get('rename')!(new TFile('Other.md'), 'Main/1c.md');
		expect(index.notesChanged.mock.calls).toEqual([
			['Main/1a.md'],
			['Main/1a.md'],
			['Main/1a.md'],
			['Main/Asleep/An idea.md', 'Main/1b.md'],
			['Main/1c.md'],
		]);
		// The note's new path with its old one, before its text is looked at.
		expect(index.noteRenamed.mock.calls[0]).toEqual(['Main/Asleep/An idea.md', 'Main/1b.md']);
		expect(index.noteRenamed.mock.invocationCallOrder[0]).toBeLessThan(index.notesChanged.mock.invocationCallOrder[3]!);
		expect(index.indexFilesChanged).not.toHaveBeenCalled();

		handlers.get('create')!(new TFile('compass-embeddings/a.json'));
		handlers.get('delete')!(new TFolder('compass-embeddings'));
		handlers.get('modify')!(new TFile('compass-embeddings-2/a.json'));
		expect(index.indexFilesChanged).toHaveBeenCalledTimes(2);
	});
});

describe('createNoteIndex', () => {
	beforeEach(() => {
		requestUrl.mockReset();
		vi.stubGlobal('window', { setTimeout, clearTimeout });
	});
	afterEach(() => void vi.unstubAllGlobals());

	it('sends through Obsidian, without throwing on a refusal', async () => {
		requestUrl.mockResolvedValue({ status: 401, text: '' });
		const { app } = setup();
		const index = createNoteIndex(app, { folders: () => FOLDERS, key: () => 'pa-made-up', lintState: () => 'clean', onStopped: () => undefined });
		const stopped = new Promise<void>((resolve) => index.onStateChange(() => index.state.kind === 'stopped' && resolve()));
		index.refresh();
		await stopped;
		expect(index.state).toEqual({ kind: 'stopped', reason: 'rejected-key' });
		expect(requestUrl).toHaveBeenCalledTimes(1);
		expect(requestUrl).toHaveBeenCalledWith(expect.objectContaining({ method: 'POST', throw: false }));
	});
});
