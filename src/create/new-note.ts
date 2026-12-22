import { MarkdownView, Menu, Notice, TAbstractFile, TFile, TFolder } from 'obsidian';
import type CompassPlugin from '../main';
import { idsOf, newNoteBasename, NewNotePlan, planBranch, planNewChain, planNextNote } from 'dotted-folgezettel';
import { mainNoteFiles, mainNotesFolderProblem } from '../lint/vault-notes';
import { isFolderSet, isMainNotePath, VAULT_ROOT } from '../utils/folder-path';
import { newNoteContent } from './new-note-content';
import { TitleModal } from './title-modal';

/** A command that makes a note from a main note, or from the main notes folder. */
type NewNoteCommand = { id: string; name: string; icon: string } & (
	| { onNote: true; plan: (note: TFile, existingIds: ReadonlySet<string>) => NewNotePlan }
	| { onNote: false; plan: (existingIds: ReadonlySet<string>) => NewNotePlan }
);

/** The file menu section holding Compass's items, kept apart from the others by separators. */
const MENU_SECTION = 'compass';

const COMMANDS: NewNoteCommand[] = [
	{
		id: 'new-next-note',
		name: 'New next note',
		icon: 'file-plus',
		onNote: true,
		plan: (note, ids) => planNextNote(note.basename, ids),
	},
	{
		id: 'new-branch',
		name: 'New branch',
		icon: 'git-branch-plus',
		onNote: true,
		plan: (note, ids) => planBranch(note.basename, ids),
	},
	{ id: 'new-chain', name: 'New chain', icon: 'list-plus', onNote: false, plan: planNewChain },
];

/** Adds the New next note, New branch and New chain commands, and their items in the file menu. */
export function registerNoteCreation(plugin: CompassPlugin): void {
	for (const command of COMMANDS) {
		plugin.addCommand({
			id: command.id,
			name: command.name,
			icon: command.icon,
			callback: () => runFromPalette(plugin, command),
		});
	}
	plugin.registerEvent(
		plugin.app.workspace.on('file-menu', (menu, file) => addMenuItems(plugin, menu, file)),
	);
}

/** A main note gets all three items; the main notes folder gets New chain. Nothing else gets any. */
function addMenuItems(plugin: CompassPlugin, menu: Menu, file: TAbstractFile): void {
	const folder = plugin.settings.mainNotesFolder;
	const note = file instanceof TFile && isMainNotePath(file.path, folder) ? file : null;
	const isFolder = file instanceof TFolder && isMainNotesFolder(file, folder);
	if (!note && !isFolder) return;
	const ids = existingIds(plugin);
	for (const command of COMMANDS) {
		let plan: NewNotePlan;
		if (command.onNote) {
			if (!note) continue;
			plan = command.plan(note, ids);
		} else {
			plan = command.plan(ids);
		}
		menu.addItem((item) => {
			item.setIcon(command.icon).setSection(MENU_SECTION);
			if (plan.ok) {
				item.setTitle(command.name).onClick(() => askForTitle(plugin, command, plan));
			} else {
				item.setTitle(titleWithReason(command.name, plan.reason)).setDisabled(true);
			}
		});
	}
}

function runFromPalette(plugin: CompassPlugin, command: NewNoteCommand): void {
	const folder = plugin.settings.mainNotesFolder;
	const problem = mainNotesFolderProblem(plugin.app, folder);
	if (problem) {
		new Notice(problem);
		return;
	}
	const ids = existingIds(plugin);
	let plan: NewNotePlan;
	if (command.onNote) {
		const note = plugin.app.workspace.getActiveFile();
		if (!note) {
			new Notice('Open a main note first');
			return;
		}
		if (!isMainNotePath(note.path, folder)) {
			new Notice(`"${note.basename}" isn't a main note`);
			return;
		}
		plan = command.plan(note, ids);
	} else {
		plan = command.plan(ids);
	}
	if (plan.ok) askForTitle(plugin, command, plan);
	else new Notice(plan.reason);
}

function askForTitle(plugin: CompassPlugin, command: NewNoteCommand, plan: NewNotePlan & { ok: true }): void {
	new TitleModal(plugin.app, command.name, plan.id, (title) => createNote(plugin, plan, title)).open();
}

/** Creates the note at the top level of the main notes folder and opens it in the current tab, cursor at the end. */
async function createNote(plugin: CompassPlugin, plan: NewNotePlan & { ok: true }, title: string): Promise<void> {
	const { app, settings } = plugin;
	// The ID may have been taken while the modal was open.
	if (existingIds(plugin).has(plan.id)) {
		new Notice(`${plan.id} already exists`);
		return;
	}
	const folder = settings.mainNotesFolder === VAULT_ROOT ? '' : `${settings.mainNotesFolder}/`;
	const heading = title !== '' && settings.titleHeading !== 'off' ? title : null;
	let file: TFile;
	try {
		file = await app.vault.create(
			`${folder}${newNoteBasename(plan.id, title)}.md`,
			newNoteContent(plan.previous, heading),
		);
	} catch (error) {
		new Notice(`Couldn't create the note: ${error instanceof Error ? error.message : String(error)}`);
		return;
	}
	const leaf = app.workspace.getLeaf(false);
	await leaf.openFile(file, { active: true });
	if (leaf.view instanceof MarkdownView) {
		const { editor } = leaf.view;
		const last = editor.lastLine();
		editor.setCursor({ line: last, ch: editor.getLine(last).length });
		editor.focus();
	}
}

/** The IDs of every main note, as written. */
function existingIds(plugin: CompassPlugin): Set<string> {
	const files = mainNoteFiles(plugin.app, plugin.settings.mainNotesFolder) ?? [];
	return idsOf(files.map((file) => file.basename));
}

function isMainNotesFolder(folder: TFolder, mainNotesFolder: string): boolean {
	if (!isFolderSet(mainNotesFolder)) return false;
	return mainNotesFolder === VAULT_ROOT ? folder.isRoot() : folder.path === mainNotesFolder;
}

/**
 * A menu item can't show a tooltip, so a disabled item shows why under its title. A native menu (the
 * macOS default) shows only the text, so a separator, hidden in Obsidian's own menus, keeps it readable.
 */
function titleWithReason(title: string, reason: string): DocumentFragment {
	const fragment = createFragment();
	fragment.appendText(title);
	fragment.createSpan({ cls: 'compass-menu-separator', text: ' — ' });
	fragment.createDiv({ cls: 'compass-menu-reason', text: reason });
	return fragment;
}
