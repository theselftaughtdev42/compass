import { Notice, TFile } from 'obsidian';
import type CompassPlugin from '../main';
import { sleepingFolderProblem } from '../lint/vault-notes';
import { MENU_SECTION } from '../utils/constants';
import { noteKind, pathInFolder } from '../utils/folder-path';

const NAME = 'Put to sleep';
const ICON = 'moon';

/** Adds the Put to sleep command, and its item in the file menu of each note it can be used on. */
export function registerPutToSleep(plugin: CompassPlugin): void {
	const { workspace } = plugin.app;
	plugin.addCommand({
		id: 'put-to-sleep',
		name: NAME,
		icon: ICON,
		callback: () => {
			const note = workspace.getActiveFile();
			if (note) void putToSleep(plugin, note);
			else new Notice(sleepingFolderProblem(plugin.app, plugin.settings) ?? 'Open a note first');
		},
	});
	plugin.registerEvent(
		workspace.on('file-menu', (menu, file) => {
			if (!(file instanceof TFile) || putToSleepProblem(plugin, file)) return;
			menu.addItem((item) =>
				item
					.setTitle(NAME)
					.setIcon(ICON)
					.setSection(MENU_SECTION)
					.onClick(() => void putToSleep(plugin, file)),
			);
		}),
	);
}

/**
 * Moves `note` to the top level of the Sleeping folder, its name and content unchanged. If it can't, it says why
 * in a notice and leaves the note where it was. If only updating links fails, it says that instead.
 */
export async function putToSleep(plugin: CompassPlugin, note: TFile): Promise<void> {
	const { app, settings } = plugin;
	const problem = putToSleepProblem(plugin, note);
	if (problem) {
		new Notice(problem);
		return;
	}
	const path = pathInFolder(settings.sleepingFolder, note.name);
	if (app.vault.getAbstractFileByPath(path)) {
		new Notice(`The Sleeping folder already has a note named "${note.basename}"`);
		return;
	}
	try {
		// Not `vault.rename`: the file manager also updates links to the note, as the user has set in Obsidian.
		await app.fileManager.renameFile(note, path);
	} catch (error) {
		// Obsidian moves the note before it updates links, so the note may have moved even though this failed.
		const failure = note.path === path ? 'The note is asleep, but links to it may not be updated' : "Couldn't put the note to sleep";
		new Notice(`${failure}: ${error instanceof Error ? error.message : String(error)}`);
	}
}

/** Why `note` can't be put to sleep, or null if it can, going by the folder settings and where the note is. */
function putToSleepProblem(plugin: CompassPlugin, note: TFile): string | null {
	const problem = sleepingFolderProblem(plugin.app, plugin.settings);
	if (problem) return problem;
	if (note.extension !== 'md') return `"${note.name}" isn't a note`;
	switch (noteKind(note.path, plugin.settings)) {
		case 'main':
			return `"${note.basename}" is a main note, so it can't be put to sleep`;
		case 'sleeping':
			return `"${note.basename}" is already asleep`;
		default:
			return null;
	}
}
