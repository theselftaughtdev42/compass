/**
 * Where `folder` ends up when the folder at `oldPath` is renamed to `newPath`,
 * or null if the rename doesn't touch it. Paths are vault-relative; `'/'` is the vault root and `''` means no folder is set.
 */
export function renamedFolderPath(folder: string, oldPath: string, newPath: string): string | null {
	if (folder === '' || folder === '/' || oldPath === '') return null;
	if (folder === oldPath) return newPath;
	if (folder.startsWith(`${oldPath}/`)) return newPath + folder.slice(oldPath.length);
	return null;
}

/**
 * Whether the file at `path` is a main note: a markdown file inside `mainNotesFolder` (at any depth).
 * With no folder set (`''`) nothing is a main note; with the vault root (`'/'`) every markdown file is.
 */
export function isMainNotePath(path: string, mainNotesFolder: string): boolean {
	if (mainNotesFolder === '' || !path.endsWith('.md')) return false;
	return mainNotesFolder === '/' || path.startsWith(`${mainNotesFolder}/`);
}
