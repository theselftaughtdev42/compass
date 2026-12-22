/**
 * Where a note sits relative to the main notes folder: at its top level (a main note) or in one of its
 * subfolders (N5). Source of truth: spec/dotted-folgezettel-ids.md.
 *
 * Paths are relative to one root and use `/`. `folder` has no leading or trailing `/`, and is `''` when
 * the main notes folder is the root itself.
 */

/** Whether the file at `path` is a Markdown note in `folder`, at any depth. */
export function isNoteInFolder(path: string, folder: string): boolean {
	if (!path.endsWith('.md')) return false;
	return folder === '' || path.startsWith(`${folder}/`);
}

/** Whether the file at `path` is a main note: a Markdown note at the top level of `folder`, not in a subfolder (N5). */
export function isMainNoteInFolder(path: string, folder: string): boolean {
	if (!isNoteInFolder(path, folder)) return false;
	const parent = path.slice(0, Math.max(path.lastIndexOf('/'), 0));
	return parent === folder;
}
