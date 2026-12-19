/** The main notes folder setting when no folder is set: nothing is read or linted. */
export const NO_FOLDER = '';
/** The main notes folder setting for the whole vault. */
export const VAULT_ROOT = '/';

/** Whether a main notes folder is set (the vault root counts). */
export function isFolderSet(mainNotesFolder: string): boolean {
	return mainNotesFolder !== NO_FOLDER;
}

/**
 * Where `folder` ends up when the folder at `oldPath` is renamed to `newPath`,
 * or null if the rename doesn't touch it. Paths are vault-relative; see {@link VAULT_ROOT} and {@link NO_FOLDER}.
 */
export function renamedFolderPath(folder: string, oldPath: string, newPath: string): string | null {
	if (!isFolderSet(folder) || folder === VAULT_ROOT || oldPath === '') return null;
	if (folder === oldPath) return newPath;
	if (folder.startsWith(`${oldPath}/`)) return newPath + folder.slice(oldPath.length);
	return null;
}

/**
 * Whether the file at `path` is a note in `mainNotesFolder` (a markdown file at any depth), which lint reads.
 * With no folder set nothing is; with the vault root every markdown file is.
 */
export function isInMainNotesFolderPath(path: string, mainNotesFolder: string): boolean {
	if (!isFolderSet(mainNotesFolder) || !path.endsWith('.md')) return false;
	return mainNotesFolder === VAULT_ROOT || path.startsWith(`${mainNotesFolder}/`);
}

/**
 * Whether the file at `path` is a main note: a markdown file at the top level of `mainNotesFolder`.
 * A note in one of its subfolders isn't (N8). With no folder set nothing is a main note.
 */
export function isMainNotePath(path: string, mainNotesFolder: string): boolean {
	if (!isInMainNotesFolderPath(path, mainNotesFolder)) return false;
	const parent = path.slice(0, Math.max(path.lastIndexOf('/'), 0));
	return parent === (mainNotesFolder === VAULT_ROOT ? '' : mainNotesFolder);
}
