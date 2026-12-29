import { getFrontMatterInfo, Notice, TFile } from 'obsidian';
import { newNoteBasename, NewNotePlan, planNewChain } from 'dotted-folgezettel';
import { TitleModal } from '../create/title-modal';
import { mainNoteIds, mainNotesFolderProblem, saveEdits } from '../lint/vault-notes';
import type CompassPlugin from '../main';
import { noteKind, pathInFolder } from '../utils/folder-path';
import { placeBeside } from './place';
import { withTitleHeading } from './title-heading';

type Plan = NewNotePlan & { ok: true };

/**
 * Asks the user to confirm the title of `note`, then establishes it at the place beside the main note `beside`, or as
 * the start of a new chain if that is null. Nothing changes until they confirm.
 */
export async function askToEstablish(plugin: CompassPlugin, note: TFile, beside: TFile | null): Promise<void> {
	const plan = planEstablishing(plugin, note, beside);
	if (!plan.ok) {
		new Notice(plan.reason);
		return;
	}
	// So that Obsidian has read the note as it is, headings included, by the time the user confirms.
	await saveEdits(plugin.app, note);
	let { id } = plan;
	new TitleModal(plugin.app, {
		heading: 'Establish note',
		id,
		title: note.basename,
		button: 'Establish',
		submit: async (title, modal) => {
			// Main notes may have come, gone or been renamed while the modal was open, such as by sync.
			const now = planEstablishing(plugin, note, beside);
			if (!now.ok) {
				modal.refuse(now.reason);
			} else if (now.id !== id) {
				const why = mainNoteIds(plugin.app, plugin.settings).has(id) ? `${id} has just been taken` : `${id} is no longer the place here`;
				id = now.id;
				modal.refuse(`${why}. Select "Establish" again to use ${id} instead.`, id);
			} else {
				const failure = await establish(plugin, note, now, title);
				if (failure === null) modal.close();
				else modal.refuse(failure);
			}
		},
	}).open();
}

/** The ID and previous link `note` would get, going by the main notes there are now, or why it can't be established. */
function planEstablishing({ app, settings }: CompassPlugin, note: TFile, beside: TFile | null): NewNotePlan {
	const refuse = (reason: string): NewNotePlan => ({ ok: false, reason });
	const exists = (file: TFile) => app.vault.getFileByPath(file.path) === file;
	const problem = mainNotesFolderProblem(app, settings.mainNotesFolder);
	if (problem) return refuse(problem);
	if (!exists(note)) return refuse(`"${note.basename}" no longer exists`);
	if (noteKind(note.path, settings) === 'main') return refuse(`"${note.basename}" is already a main note`);
	const ids = mainNoteIds(app, settings);
	if (!beside) return planNewChain(ids);
	const place = exists(beside) && noteKind(beside.path, settings) === 'main' ? placeBeside(beside.basename, ids) : null;
	if (!place) return refuse(`"${beside.basename}" is no longer a main note with an ID, so pick another place`);
	return { ok: true, id: place.id, previous: beside.basename };
}

/**
 * Sets the previous link and heading of `note`, then renames and moves it in one step. Returns null once it is a main
 * note, even if updating links to it failed, which a notice says. If it can't be established, puts its text back and
 * returns why.
 */
async function establish(plugin: CompassPlugin, note: TFile, plan: Plan, title: string): Promise<string | null> {
	const { app, settings } = plugin;
	const basename = newNoteBasename(plan.id, title);
	const path = pathInFolder(settings.mainNotesFolder, `${basename}.md`);
	let original: string | null = null;
	let written = '';
	try {
		await saveEdits(app, note);
		original = written = await app.vault.read(note);
		// The heading first, as where it is comes from Obsidian's reading of the unchanged text.
		if (withHeading(plugin, note, original, basename) !== original) {
			written = await app.vault.process(note, (text) => withHeading(plugin, note, text, basename));
		}
		await setPreviousLink(plugin, note, plan.previous);
		written = await app.vault.read(note);
		// Not `vault.rename`: the file manager also updates links to the note, as the user has set in Obsidian.
		await app.fileManager.renameFile(note, path);
	} catch (error) {
		const reason = error instanceof Error ? error.message : String(error);
		// Obsidian moves the note before it updates links, so the note may have moved even though this failed.
		if (note.path === path) {
			new Notice(`The note is established, but links to it may not be updated: ${reason}`);
			return null;
		}
		const isTextBack = original === null || (await putBack(plugin, note, written, original));
		return `Couldn't establish the note: ${reason}${isTextBack ? '' : '. Its heading or previous link may have changed.'}`;
	}
	return null;
}

/** `text`, the text of `note`, with the heading a main note named `basename` needs. */
function withHeading({ app, settings }: CompassPlugin, note: TFile, text: string, basename: string): string {
	const first = app.metadataCache.getFileCache(note)?.headings?.[0];
	const heading = first
		? { text: first.heading.trim(), level: first.level, start: first.position.start.offset, end: first.position.end.offset }
		: null;
	return withTitleHeading({ text, contentStart: getFrontMatterInfo(text).contentStart, heading }, basename, settings);
}

/** Makes `previous` the only previous link of `note`, or removes any it has if that is null. */
async function setPreviousLink({ app }: CompassPlugin, note: TFile, previous: string | null): Promise<void> {
	const isPrevious = (key: string) => key.toLowerCase() === 'previous';
	// Obsidian rewrites the properties even if nothing in them changes.
	if (previous === null && !Object.keys(app.metadataCache.getFileCache(note)?.frontmatter ?? {}).some(isPrevious)) return;
	await app.fileManager.processFrontMatter(note, (properties: Record<string, unknown>) => {
		// Obsidian takes `Previous` for the same property, but lint doesn't.
		for (const key of Object.keys(properties)) {
			if (isPrevious(key) && (previous === null || key !== 'previous')) delete properties[key];
		}
		if (previous !== null) properties.previous = `[[${previous}]]`;
	});
}

/** Puts the text of `note` back to `original`, unless something else has changed it since it was `written`. Returns whether it is back. */
async function putBack({ app }: CompassPlugin, note: TFile, written: string, original: string): Promise<boolean> {
	if (written === original) return true;
	try {
		return (await app.vault.process(note, (text) => (text === written ? original : text))) === original;
	} catch {
		return false;
	}
}
