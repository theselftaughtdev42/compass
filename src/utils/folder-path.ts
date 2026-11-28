/**
 * Where `folder` ends up when the folder at `oldPath` is renamed to `newPath`,
 * or null if the rename doesn't touch it. Paths are vault-relative; `''` is the vault root.
 */
export function renamedFolderPath(folder: string, oldPath: string, newPath: string): string | null {
	if (folder === '' || oldPath === '') return null;
	if (folder === oldPath) return newPath;
	if (folder.startsWith(`${oldPath}/`)) return newPath + folder.slice(oldPath.length);
	return null;
}

/** Whether the file at `path` is a main note: a markdown file inside `mainNotesFolder` (at any depth). */
export function isMainNotePath(path: string, mainNotesFolder: string): boolean {
	return path.endsWith('.md') && (mainNotesFolder === '' || path.startsWith(`${mainNotesFolder}/`));
}
