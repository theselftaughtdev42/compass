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
 * Whether the file at `path` is a main note: a markdown file inside `mainNotesFolder` (at any depth).
 * With no folder set nothing is a main note; with the vault root every markdown file is.
 */
export function isMainNotePath(path: string, mainNotesFolder: string): boolean {
	if (!isFolderSet(mainNotesFolder) || !path.endsWith('.md')) return false;
	return mainNotesFolder === VAULT_ROOT || path.startsWith(`${mainNotesFolder}/`);
}
