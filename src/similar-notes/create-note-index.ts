/** Connects the note index to Obsidian: the vault's notes, the index folder and the network. */
import { App, Component, requestUrl, TFile } from 'obsidian';
import { titleFromBasename } from 'dotted-folgezettel';
import { mainNoteFiles, sleepingNoteFiles } from '../lint/vault-notes';
import { INDEX_FOLDER } from '../utils/constants';
import { basenameOf, foldersKey, NoteFolders, noteKind } from '../utils/folder-path';
import { SendRequest, VoyageEmbeddingService } from './embedding-service';
import { IndexFiles, IndexFolder } from './index-files';
import { NoteIndex, NoteIndexDeps, NoteToIndex } from './note-index';

export interface NoteIndexOptions extends Pick<NoteIndexDeps, 'key' | 'lintState' | 'onStopped'> {
	/** The folder settings, as they are now. */
	folders: () => NoteFolders;
}

export function createNoteIndex(app: App, { folders, key, lintState, onStopped }: NoteIndexOptions): NoteIndex {
	return new NoteIndex({
		key,
		lintState,
		onStopped,
		scope: () => foldersKey(folders()),
		notes: () => notesToIndex(app, folders()),
		read: (path) => readNote(app, path, folders),
		readOther: (path) => readOtherNote(app, path, folders),
		exists: (path) => app.vault.getFileByPath(path) !== null,
		embeddings: new VoyageEmbeddingService(send),
		files: new IndexFiles(vaultIndexFolder(app)),
	});
}

/** Tells `index` when the device is back online, and of every change to a main note, sleeping note or index file, for as long as `owner` is loaded. */
export function watchVault({ vault }: App, owner: Component, index: NoteIndex, folders: () => NoteFolders): void {
	const changed = (...paths: string[]) => {
		if (paths.some((path) => path === INDEX_FOLDER || path.startsWith(`${INDEX_FOLDER}/`))) index.indexFilesChanged();
		const notes = paths.filter((path) => isNoteToIndex(path, folders()));
		if (notes.length > 0) index.notesChanged(...notes);
	};
	owner.registerDomEvent(window, 'online', () => index.backOnline());
	owner.registerEvent(vault.on('create', (file) => changed(file.path)));
	owner.registerEvent(vault.on('modify', (file) => changed(file.path)));
	owner.registerEvent(vault.on('delete', (file) => changed(file.path)));
	owner.registerEvent(
		vault.on('rename', (file, oldPath) => {
			index.noteRenamed(file.path, oldPath);
			changed(file.path, oldPath);
		}),
	);
}

function isNoteToIndex(path: string, folders: NoteFolders): boolean {
	const kind = noteKind(path, folders);
	return kind === 'main' || kind === 'sleeping';
}

/** Every main note and sleeping note. A main note's title comes after its ID; a sleeping note has no ID. */
export function notesToIndex(app: App, folders: NoteFolders): NoteToIndex[] {
	const toIndex = (file: TFile, title: string) => ({ path: file.path, title, version: versionOf(file) });
	return [
		...(mainNoteFiles(app, folders) ?? []).map((file) => toIndex(file, titleFromBasename(file.basename) ?? '')),
		...sleepingNoteFiles(app, folders).map((file) => toIndex(file, file.basename)),
	];
}

/** Any note but a main note, titled as a sleeping note is, or null if it can't be read or, once read, is something else. */
export async function readOtherNote(
	app: App,
	path: string,
	folders: () => NoteFolders,
): Promise<{ title: string; content: string } | null> {
	if (app.vault.getFileByPath(path)?.extension !== 'md') return null;
	const content = await readWhile(app, path, () => noteKind(path, folders()) !== 'main');
	return content === null ? null : { title: basenameOf(path), content };
}

/** A note's content, or null if it can't be read or, once read, isn't a main note or sleeping note. */
export async function readNote(app: App, path: string, folders: () => NoteFolders): Promise<string | null> {
	return readWhile(app, path, () => isNoteToIndex(path, folders()));
}

/** The content of the file at `path`, or null if it can't be read or, once read, has moved or isn't `wanted`. */
async function readWhile(app: App, path: string, wanted: () => boolean): Promise<string | null> {
	const file = app.vault.getFileByPath(path);
	if (!file) return null;
	try {
		const content = await app.vault.cachedRead(file);
		// At another path it may be another kind of note, with another title.
		return file.path === path && wanted() ? content : null;
	} catch {
		return null;
	}
}

/** Changes whenever the file's content does. */
function versionOf({ stat }: TFile): string {
	return `${stat.mtime} ${stat.size}`;
}

/** The index folder at the top of the vault. */
export function vaultIndexFolder({ vault }: App): IndexFolder {
	const pathOf = (name: string) => `${INDEX_FOLDER}/${name}`;
	const fileOf = (name: string) => vault.getFileByPath(pathOf(name));
	return {
		list: () =>
			(vault.getFolderByPath(INDEX_FOLDER)?.children ?? [])
				.filter((file): file is TFile => file instanceof TFile && file.extension === 'json')
				.map((file) => ({ name: file.name, version: versionOf(file) })),
		read: async (name) => {
			const file = fileOf(name);
			return file ? vault.read(file) : '';
		},
		create: async (name, content) => {
			if (!vault.getFolderByPath(INDEX_FOLDER)) await vault.createFolder(INDEX_FOLDER);
			await vault.create(pathOf(name), content);
		},
		update: async (name, change) => {
			const file = fileOf(name);
			if (!file) return false;
			await vault.process(file, change);
			return true;
		},
	};
}

/** Through Obsidian, not `fetch`, which Voyage would have to allow from Obsidian's own origin. */
const send: SendRequest = async (request) => {
	const { status, text } = await requestUrl({ ...request, throw: false });
	return { status, text };
};
