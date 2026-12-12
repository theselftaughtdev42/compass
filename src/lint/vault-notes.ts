import { App, TFile, Vault } from 'obsidian';
import { MainNoteInput } from '../rules/lint';
import { isFolderSet, isMainNotePath, VAULT_ROOT } from '../utils/folder-path';

/** How long to wait for the metadata cache before linting with what it has. */
const CACHE_WAIT_MS = 3000;

/**
 * Every markdown file in the main notes folder, with `previous` and the first
 * heading read from the metadata cache, or null if the folder doesn't exist. Reads nothing with no folder set.
 */
export async function collectMainNotes(
	app: App,
	mainNotesFolder: string,
): Promise<MainNoteInput[] | null> {
	// Walk only the main notes folder rather than listing every file in the vault.
	if (!isFolderSet(mainNotesFolder)) return [];
	const folder = mainNotesFolder === VAULT_ROOT ? app.vault.getRoot() : app.vault.getFolderByPath(mainNotesFolder);
	if (!folder) return null;
	const files: TFile[] = [];
	Vault.recurseChildren(folder, (file) => {
		if (file instanceof TFile && file.extension === 'md') files.push(file);
	});

	// Right after startup some notes may not be indexed yet; linting them would
	// report a missing previous link that is really there.
	if (files.some((file) => !app.metadataCache.getFileCache(file))) await cacheResolved(app);

	return files.map((file) => toInput(app, file));
}

/** Whether `file` is a main note: a markdown file inside the main notes folder (at any depth). */
export function isInMainNotesFolder(file: TFile, mainNotesFolder: string): boolean {
	return isMainNotePath(file.path, mainNotesFolder);
}

function toInput(app: App, file: TFile): MainNoteInput {
	const cache = app.metadataCache.getFileCache(file);
	const frontmatter = cache?.frontmatter as { previous?: unknown } | undefined;
	const first = cache?.headings?.[0];
	return {
		path: file.path,
		basename: file.basename,
		previous: frontmatter?.previous,
		heading: first ? { text: first.heading.trim(), level: first.level } : null,
	};
}

/** Resolves on the metadata cache's next `resolved` event, or after a timeout. */
function cacheResolved(app: App): Promise<void> {
	return new Promise((resolve) => {
		const done = () => {
			app.metadataCache.offref(ref);
			window.clearTimeout(timer);
			resolve();
		};
		const ref = app.metadataCache.on('resolved', done);
		const timer = window.setTimeout(done, CACHE_WAIT_MS);
	});
}
