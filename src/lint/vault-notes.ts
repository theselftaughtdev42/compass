import { App, MarkdownView, TFile, TFolder, Vault } from 'obsidian';
import { idsOf } from 'dotted-folgezettel';
import { CompassNoteInput } from '../compass-rules/lint';
import { areFoldersSame, isFolderSet, isLinted, NoteFolders, noteKind, VAULT_ROOT } from '../utils/folder-path';

/** How long to wait for the metadata cache to index another file before linting with what it has. */
const CACHE_WAIT_MS = 3000;

/**
 * Every markdown file in the main notes folder, at any depth, except sleeping notes, with `previous` and the
 * first heading read from the metadata cache, or null if the folder doesn't exist. Reads nothing with no folder set.
 * Notes in a subfolder are marked `inSubfolder`: lint only flags them (N5).
 */
export async function collectMainNotes(app: App, folders: NoteFolders): Promise<CompassNoteInput[] | null> {
	const folder = folderOf(app, folders.mainNotesFolder);
	if (folder === undefined) return [];
	if (!folder) return null;
	const files = filesIn(folder, (path) => isLinted(path, folders));

	// Right after startup some notes may not be indexed yet; linting them would
	// report a missing previous link that is really there.
	await indexed(app, files);

	return files.map((file) => toInput(app, file, noteKind(file.path, folders) === 'in-subfolder'));
}

/** Every main note. Null if the main notes folder doesn't exist. */
export function mainNoteFiles(app: App, folders: NoteFolders): TFile[] | null {
	const folder = folderOf(app, folders.mainNotesFolder);
	if (folder === undefined) return [];
	if (!folder) return null;
	return folder.children.filter((file): file is TFile => file instanceof TFile && noteKind(file.path, folders) === 'main');
}

/** The IDs of every main note, as written. */
export function mainNoteIds(app: App, folders: NoteFolders): Set<string> {
	return idsOf((mainNoteFiles(app, folders) ?? []).map((file) => file.basename));
}

/** Every sleeping note, in subfolders of the Sleeping folder too. None if that folder isn't set or doesn't exist. */
export function sleepingNoteFiles(app: App, folders: NoteFolders): TFile[] {
	const folder = folderOf(app, folders.sleepingFolder);
	if (!folder) return [];
	return filesIn(folder, (path) => noteKind(path, folders) === 'sleeping');
}

/**
 * Why a command that needs the main notes folder can't run, or null if it can: no folder is set,
 * or the folder set doesn't exist (for example, deleted or renamed outside Obsidian).
 */
export function mainNotesFolderProblem(app: App, mainNotesFolder: string): string | null {
	const folder = folderOf(app, mainNotesFolder);
	if (folder === undefined) return 'Set the main notes folder in Compass settings first';
	if (!folder) return missingFolderMessage(mainNotesFolder);
	return null;
}

/**
 * Why the Sleeping folder can't be used, or null if it can: none is set, it doesn't exist, or it is the main
 * notes folder. Settings refuse that last one, but it can still arrive through sync or an edited settings file.
 */
export function sleepingFolderProblem(app: App, folders: NoteFolders): string | null {
	const folder = folderOf(app, folders.sleepingFolder);
	if (folder === undefined) return 'Set the Sleeping folder in Compass settings first';
	if (areFoldersSame(folders)) return "The Sleeping folder can't be the main notes folder: change one in Compass settings";
	if (!folder) return `Sleeping folder not found: "${folders.sleepingFolder}"`;
	return null;
}

/** Why a command that works on a note can't use `file`, or null if it is a note. */
export function notANoteProblem(file: TFile): string | null {
	return file.extension === 'md' ? null : `"${file.name}" isn't a note`;
}

/** Saves what the user has just typed in `note`, which Obsidian does a moment later, so that it is used as it is. */
export async function saveEdits(app: App, note: TFile): Promise<void> {
	const views = app.workspace.getLeavesOfType('markdown').map(({ view }) => view);
	for (const view of views) {
		if (!(view instanceof MarkdownView) || view.file !== note) continue;
		try {
			await view.save();
		} catch {
			// Obsidian tries again itself. Meanwhile the note is used as last saved.
		}
	}
}

/** What to tell the user when the main notes folder set doesn't exist. */
export function missingFolderMessage(mainNotesFolder: string): string {
	return `Main notes folder not found: "${mainNotesFolder}"`;
}

/** The folder a folder setting names; null if it doesn't exist, undefined with no folder set. */
function folderOf(app: App, path: string): TFolder | null | undefined {
	if (!isFolderSet(path)) return undefined;
	return path === VAULT_ROOT ? app.vault.getRoot() : app.vault.getFolderByPath(path);
}

/** Every file in `folder`, at any depth, whose path is `wanted`. */
function filesIn(folder: TFolder, wanted: (path: string) => boolean): TFile[] {
	const files: TFile[] = [];
	Vault.recurseChildren(folder, (file) => {
		if (file instanceof TFile && wanted(file.path)) files.push(file);
	});
	return files;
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
 * Resolves once the metadata cache has indexed every one of `files`, or has indexed nothing for a while: a slow
 * device may need long for a big vault, and linting before it is done would report issues that aren't there. Not on the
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
			window.clearTimeout(timer);
			timer = window.setTimeout(done, CACHE_WAIT_MS);
			pending.delete(file);
			if (pending.size === 0) done();
		});
		// `resolved` fires as each batch finishes: re-check what is left, which also drops deleted files.
		const resolved = metadataCache.on('resolved', () => {
			for (const file of pending) if (!waitingFor(file)) pending.delete(file);
			if (pending.size === 0) done();
		});
		let timer = window.setTimeout(done, CACHE_WAIT_MS);
	});
}
