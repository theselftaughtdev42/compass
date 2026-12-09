import { Plugin } from 'obsidian';
import { registerLint, settingsChanged } from './commands/lint';
import {
	CompassSettings,
	CompassSettingTab,
	DEFAULT_SETTINGS,
	followMainNotesFolderRenames,
	normalizeFolderPath,
} from './settings';
import { lintOptionsFrom } from './settings-defaults';

export default class CompassPlugin extends Plugin {
	settings!: CompassSettings;

	async onload() {
		await this.loadSettings();
		this.addSettingTab(new CompassSettingTab(this.app, this));
		followMainNotesFolderRenames(this);
		registerLint(this);
	}

	onunload() {}

	async loadSettings() {
		this.settings = Object.assign(
			{},
			DEFAULT_SETTINGS,
			(await this.loadData()) as Partial<CompassSettings>,
		);
		// data.json may be edited by hand, e.g. with a trailing slash.
		const folder: unknown = this.settings.mainNotesFolder;
		this.settings.mainNotesFolder =
			typeof folder === 'string' ? normalizeFolderPath(folder) : DEFAULT_SETTINGS.mainNotesFolder;
		this.settings.autoRerunLint = this.settings.autoRerunLint !== false;
		Object.assign(this.settings, lintOptionsFrom(this.settings));
	}

	/** Saves settings and re-lints any open lint panel. */
	async saveSettings() {
		await this.saveData(this.settings);
		settingsChanged(this);
	}
}
