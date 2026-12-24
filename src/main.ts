import { Plugin } from 'obsidian';
import { registerLint } from './commands/lint';
import { registerNoteCreation } from './create/new-note';
import type { LintStore } from './lint/lint-store';
import {
	CompassSettings,
	CompassSettingTab,
	DEFAULT_SETTINGS,
	followFolderRenames,
	normalizeFolderPath,
} from './settings';
import { lintOptionsFrom } from './settings-defaults';
import { registerPutToSleep } from './sleep/put-to-sleep';

export default class CompassPlugin extends Plugin {
	settings!: CompassSettings;
	private lintStore!: LintStore;

	async onload() {
		await this.loadSettings();
		this.addSettingTab(new CompassSettingTab(this.app, this));
		this.lintStore = registerLint(this);
		registerNoteCreation(this);
		registerPutToSleep(this);
		followFolderRenames(this);
	}

	onunload() {}

	async loadSettings() {
		this.settings = Object.assign(
			{},
			DEFAULT_SETTINGS,
			(await this.loadData()) as Partial<CompassSettings>,
		);
		// data.json may be edited by hand, e.g. with a trailing slash.
		for (const key of ['mainNotesFolder', 'sleepingFolder'] as const) {
			const folder: unknown = this.settings[key];
			this.settings[key] = typeof folder === 'string' ? normalizeFolderPath(folder) : DEFAULT_SETTINGS[key];
		}
		this.settings.autoLint = this.settings.autoLint !== false;
		this.settings.showInStatusBar = this.settings.showInStatusBar !== false;
		Object.assign(this.settings, lintOptionsFrom(this.settings));
	}

	/** Saves settings and tells the lint store; pass `affectsResults: false` for a setting the lint doesn't read. */
	async saveSettings({ affectsResults = true }: { affectsResults?: boolean } = {}) {
		await this.saveData(this.settings);
		this.lintStore.settingsChanged({ affectsResults });
	}

	/** Saves one setting and tells the lint store in the way that setting needs. */
	async setSetting<K extends keyof CompassSettings>(key: K, value: CompassSettings[K]) {
		this.settings[key] = value;
		if (key === 'autoLint') {
			await this.saveData(this.settings);
			this.lintStore.autoLintChanged();
			return;
		}
		// The status bar setting only changes what is shown, not the lint results.
		await this.saveSettings({ affectsResults: key !== 'showInStatusBar' });
	}
}
