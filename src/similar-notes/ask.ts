/** Asking for similar notes: the command, and its item in the file menu. */
import { MarkdownView, Notice, TFile } from 'obsidian';
import { showPanelTab } from '../commands/lint';
import type CompassPlugin from '../main';
import { mainNotesFolderProblem } from '../lint/vault-notes';
import { MENU_SECTION } from '../utils/constants';
import { noteKind } from '../utils/folder-path';

const NAME = 'Find similar notes';
const ICON = 'search';

/** Adds the Find similar notes command, and its item in the file menu of each note it can be used on, while the feature is on. */
export function registerFindSimilarNotes(plugin: CompassPlugin): void {
	const { app, similarNotes } = plugin;
	const { workspace } = app;
	plugin.addCommand({
		id: 'find-similar-notes',
		name: NAME,
		icon: ICON,
		checkCallback: (checking) => {
			if (similarNotes.state === 'off') return false;
			if (!checking) runFromPalette(plugin);
			return true;
		},
	});
	plugin.registerEvent(
		workspace.on('file-menu', (menu, file) => {
			if (similarNotes.state === 'off' || !(file instanceof TFile) || problemWith(plugin, file)) return;
			menu.addItem((item) =>
				item
					.setTitle(NAME)
					.setIcon(ICON)
					.setSection(MENU_SECTION)
					.onClick(() => void findSimilarNotes(plugin, file)),
			);
		}),
	);
	plugin.registerEvent(app.vault.on('rename', (file, oldPath) => similarNotes.noteRenamed(file.path, oldPath)));
}

function runFromPalette(plugin: CompassPlugin): void {
	const note = plugin.app.workspace.getActiveFile();
	const problem = note
		? problemWith(plugin, note)
		: (mainNotesFolderProblem(plugin.app, plugin.settings.mainNotesFolder) ?? 'Open a note first');
	if (problem) new Notice(problem);
	else if (note) void findSimilarNotes(plugin, note);
}

/** Asks for the notes similar to `note` and shows the Similar notes tab, which says how it goes. */
async function findSimilarNotes(plugin: CompassPlugin, note: TFile): Promise<void> {
	await saveEdits(plugin, note);
	plugin.similarNotes.ask(note.path);
	await showPanelTab(plugin, 'similar');
}

/** Saves what the user has just typed in `note`, which Obsidian does a moment later, so that it is asked about as it is. */
async function saveEdits({ app }: CompassPlugin, note: TFile): Promise<void> {
	const views = app.workspace.getLeavesOfType('markdown').map(({ view }) => view);
	for (const view of views) {
		if (!(view instanceof MarkdownView) || view.file !== note) continue;
		try {
			await view.save();
		} catch {
			// Obsidian tries again itself. Meanwhile the note is asked about as last saved.
		}
	}
}

/** Why the user can't ask about `note`, or null if they can. */
function problemWith({ app, settings }: CompassPlugin, note: TFile): string | null {
	const problem = mainNotesFolderProblem(app, settings.mainNotesFolder);
	if (problem) return problem;
	if (note.extension !== 'md') return `"${note.name}" isn't a note`;
	return noteKind(note.path, settings) === 'main' ? `"${note.basename}" is already a main note, so it has a place` : null;
}
