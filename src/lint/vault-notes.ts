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
	const files = mainNoteFiles(app, mainNotesFolder);
	if (!files) return null;

	// Right after startup some notes may not be indexed yet; linting them would
	// report a missing previous link that is really there.
	await indexed(app, files);

	return files.map((file) => toInput(app, file));
}

/** Every markdown file in the main notes folder, or null if the folder doesn't exist. None with no folder set. */
export function mainNoteFiles(app: App, mainNotesFolder: string): TFile[] | null {
	// Walk only the main notes folder rather than listing every file in the vault.
	if (!isFolderSet(mainNotesFolder)) return [];
	const folder = mainNotesFolder === VAULT_ROOT ? app.vault.getRoot() : app.vault.getFolderByPath(mainNotesFolder);
	if (!folder) return null;
	const files: TFile[] = [];
	Vault.recurseChildren(folder, (file) => {
		if (file instanceof TFile && file.extension === 'md') files.push(file);
	});
	return files;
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

/**
 * Resolves once the metadata cache has indexed every one of `files`, or after a timeout. Not on the
 * first `resolved` event: Obsidian fires it between batches while it is still indexing a fresh vault.
 */
function indexed(app: App, files: TFile[]): Promise<void> {
	const { metadataCache, vault } = app;
	// A file deleted while we wait will never be indexed: stop waiting for it.
	const waitingFor = (file: TFile) => !metadataCache.getFileCache(file) && vault.getFileByPath(file.path) === file;
	const pending = new Set(files.filter(waitingFor));
	if (pending.size === 0) return Promise.resolve();
	return new Promise((resolve) => {
		const done = () => {
			metadataCache.offref(changed);
			metadataCache.offref(resolved);
			window.clearTimeout(timer);
			resolve();
		};
		// `changed` fires as each file is indexed, so only that file needs checking.
		const changed = metadataCache.on('changed', (file) => {
			pending.delete(file);
			if (pending.size === 0) done();
		});
		// `resolved` fires as each batch finishes: re-check what is left, which also drops deleted files.
		const resolved = metadataCache.on('resolved', () => {
			for (const file of pending) if (!waitingFor(file)) pending.delete(file);
			if (pending.size === 0) done();
		});
		const timer = window.setTimeout(done, CACHE_WAIT_MS);
	});
}
