import { TFile } from 'obsidian';
import type CompassPlugin from '../main';
import { MENU_SECTION } from '../utils/constants';

export interface NoteMenuItem {
	name: string;
	icon: string;
	/** Whether to offer it on `file`, which may not be a note. */
	isOffered: (file: TFile) => boolean;
	run: (note: TFile) => void;
}

/** Adds an item to the file menu of each note it is offered on. */
export function addNoteMenuItem(plugin: CompassPlugin, { name, icon, isOffered, run }: NoteMenuItem): void {
	plugin.registerEvent(
		plugin.app.workspace.on('file-menu', (menu, file) => {
			if (!(file instanceof TFile) || !isOffered(file)) return;
			menu.addItem((item) =>
				item
					.setTitle(name)
					.setIcon(icon)
					.setSection(MENU_SECTION)
					.onClick(() => run(file)),
			);
		}),
	);
}
