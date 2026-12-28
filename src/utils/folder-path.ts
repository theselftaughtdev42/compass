import { isMainNoteInFolder, isNoteInFolder } from 'dotted-folgezettel';

/** A folder setting when no folder is set. With no main notes folder, nothing is read or linted. */
export const NO_FOLDER = '';
/** A folder setting for the whole vault. */
export const VAULT_ROOT = '/';

/** The two folder settings, which together decide what a note is. */
export interface NoteFolders {
	mainNotesFolder: string;
	sleepingFolder: string;
}

/** Differs whenever either folder setting does. */
export function foldersKey({ mainNotesFolder, sleepingFolder }: NoteFolders): string {
	return JSON.stringify([mainNotesFolder, sleepingFolder]);
}

/** Whether a folder is set (the vault root counts). */
export function isFolderSet(folder: string): boolean {
	return folder !== NO_FOLDER;
}

/** Whether both settings name the same folder, which leaves the Sleeping folder unusable. */
export function areFoldersSame({ mainNotesFolder, sleepingFolder }: NoteFolders): boolean {
	return isFolderSet(sleepingFolder) && sleepingFolder === mainNotesFolder;
}

/**
 * Where `folder` ends up when the folder at `oldPath` is renamed to `newPath`,
 * or null if the rename doesn't touch it. Paths are vault-relative; see {@link VAULT_ROOT} and {@link NO_FOLDER}.
 */
export function renamedFolderPath(folder: string, oldPath: string, newPath: string): string | null {
	if (!isFolderSet(folder) || folder === VAULT_ROOT) return null;
	if (folder === oldPath) return newPath;
	if (folder.startsWith(`${oldPath}/`)) return newPath + folder.slice(oldPath.length);
	return null;
}

/**
 * What the file at `path` is, going by where it sits:
 * - `main`: a main note, directly in the main notes folder;
 * - `sleeping`: a sleeping note, anywhere in the Sleeping folder;
 * - `in-subfolder`: deeper in the main notes folder, which is a lint issue (N5);
 * - `other`: anywhere else, or not a markdown file.
 */
export type NoteKind = 'main' | 'sleeping' | 'in-subfolder' | 'other';

/** What the file at `path` is: the first {@link NoteKind} that fits. If the two folders are the same, no note is asleep. */
export function noteKind(path: string, folders: NoteFolders): NoteKind {
	const { mainNotesFolder, sleepingFolder } = folders;
	if (isFolderSet(mainNotesFolder) && isMainNoteInFolder(path, standardFolder(mainNotesFolder))) return 'main';
	if (isInFolder(path, sleepingFolder) && !areFoldersSame(folders)) return 'sleeping';
	return isInFolder(path, mainNotesFolder) ? 'in-subfolder' : 'other';
}

/** Whether lint reads the file at `path`: a main note, or a note in a subfolder, which it only flags (N5). */
export function isLinted(path: string, folders: NoteFolders): boolean {
	const kind = noteKind(path, folders);
	return kind === 'main' || kind === 'in-subfolder';
}

/**
 * Whether a change at `path`, a file or a folder, can change the lint: a file lint reads, or the
 * main notes folder or a folder above it, which can go or come back with no file changing.
 */
export function affectsLint(path: string, folders: NoteFolders): boolean {
	const { mainNotesFolder } = folders;
	return isLinted(path, folders) || mainNotesFolder === path || mainNotesFolder.startsWith(`${path}/`);
}

/** Whether the file at `path` is a markdown file in `folder`, at any depth. With no folder set nothing is. */
function isInFolder(path: string, folder: string): boolean {
	return isFolderSet(folder) && isNoteInFolder(path, standardFolder(folder));
}

/** The path of the file named `name` at the top level of `folder`, which must be set. */
export function pathInFolder(folder: string, name: string): string {
	return folder === VAULT_ROOT ? name : `${folder}/${name}`;
}

/** A note named in the Compass panel. */
export interface NoteRef {
	path: string;
	/** The filename without `.md`, so with a main note's ID. */
	name: string;
}

/** Filename without folder or `.md` extension. */
export function basenameOf(path: string): string {
	return path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, '');
}

/** The folder as the standard's path checks take it: `''` for the vault root. */
function standardFolder(folder: string): string {
	return folder === VAULT_ROOT ? '' : folder;
}
