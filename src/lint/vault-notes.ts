import { App, TFile, TFolder, Vault } from 'obsidian';
import { CompassNoteInput } from '../compass-rules/lint';
import { isFolderSet, isInMainNotesFolderPath, VAULT_ROOT } from '../utils/folder-path';

/** How long to wait for the metadata cache before linting with what it has. */
const CACHE_WAIT_MS = 3000;

/**
 * Every markdown file in the main notes folder, at any depth, with `previous` and the first heading read
 * from the metadata cache, or null if the folder doesn't exist. Reads nothing with no folder set.
 * Notes in a subfolder are marked `inSubfolder`: lint only flags them (N5).
 */
export async function collectMainNotes(
	app: App,
	mainNotesFolder: string,
): Promise<CompassNoteInput[] | null> {
	const folder = mainNotesFolderOf(app, mainNotesFolder);
	if (folder === undefined) return [];
	if (!folder) return null;
	const files: TFile[] = [];
	Vault.recurseChildren(folder, (file) => {
		if (file instanceof TFile && file.extension === 'md') files.push(file);
	});

	// Right after startup some notes may not be indexed yet; linting them would
	// report a missing previous link that is really there.
	await indexed(app, files);

	return files.map((file) => toInput(app, file, file.parent !== folder));
}

/** Every main note: each markdown file at the top level of the main notes folder. Null if the folder doesn't exist. */
export function mainNoteFiles(app: App, mainNotesFolder: string): TFile[] | null {
	const folder = mainNotesFolderOf(app, mainNotesFolder);
	if (folder === undefined) return [];
	if (!folder) return null;
	return folder.children.filter((file): file is TFile => file instanceof TFile && file.extension === 'md');
}

/**
 * Why a command that needs the main notes folder can't run, or null if it can: no folder is set,
 * or the folder set doesn't exist (for example, deleted or renamed outside Obsidian).
 */
export function mainNotesFolderProblem(app: App, mainNotesFolder: string): string | null {
	const folder = mainNotesFolderOf(app, mainNotesFolder);
	if (folder === undefined) return 'Set the main notes folder in Compass settings first';
	if (!folder) return missingFolderMessage(mainNotesFolder);
	return null;
}

/** What to tell the user when the main notes folder set doesn't exist. */
export function missingFolderMessage(mainNotesFolder: string): string {
	return `Main notes folder not found: "${mainNotesFolder}"`;
}

/** The main notes folder; null if it doesn't exist, undefined with no folder set. */
function mainNotesFolderOf(app: App, mainNotesFolder: string): TFolder | null | undefined {
	if (!isFolderSet(mainNotesFolder)) return undefined;
	return mainNotesFolder === VAULT_ROOT ? app.vault.getRoot() : app.vault.getFolderByPath(mainNotesFolder);
}

/** Whether lint reads `file`: a markdown file inside the main notes folder, at any depth. */
export function isInMainNotesFolder(file: TFile, mainNotesFolder: string): boolean {
	return isInMainNotesFolderPath(file.path, mainNotesFolder);
}

function toInput(app: App, file: TFile, inSubfolder: boolean): CompassNoteInput {
	const cache = app.metadataCache.getFileCache(file);
	const frontmatter = cache?.frontmatter as { previous?: unknown } | undefined;
	const first = cache?.headings?.[0];
	return {
		path: file.path,
		...(inSubfolder ? { inSubfolder } : {}),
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
