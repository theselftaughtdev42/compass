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
import { SimilarNotes } from './similar-notes/similar-notes';
import { registerPutToSleep } from './sleep/put-to-sleep';

/** The settings the lint doesn't read, so changing one never re-lints. */
const NOT_LINTED: ReadonlySet<keyof CompassSettings> = new Set(['showInStatusBar', 'similarNotes', 'voyageKeySecret']);

export default class CompassPlugin extends Plugin {
	settings!: CompassSettings;
	similarNotes!: SimilarNotes;
	private lintStore!: LintStore;

	async onload() {
		await this.loadSettings();
		this.addSettingTab(new CompassSettingTab(this.app, this));
		this.similarNotes = this.createSimilarNotes();
		this.lintStore = registerLint(this);
		registerNoteCreation(this);
		registerPutToSleep(this);
		followFolderRenames(this);
	}

	onunload() {}

	private createSimilarNotes(): SimilarNotes {
		const { secretStorage } = this.app;
		const similarNotes = new SimilarNotes({
			settings: () => this.settings,
			hasSecret: (name) => secretStorage.listSecrets().includes(name),
		});
		// Obsidian doesn't document this event. Without it, a key added or deleted in Obsidian's own
		// settings would show only once a Compass setting changes.
		this.registerEvent(secretStorage.on('changed', () => similarNotes.refresh()));
		return similarNotes;
	}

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
		this.settings.showInStatusBar = this.settings.showInStatusBar !== false;
		// Exactly true: note text must never be sent because of a damaged settings file.
		this.settings.similarNotes = this.settings.similarNotes === true;
		if (typeof this.settings.voyageKeySecret !== 'string') this.settings.voyageKeySecret = DEFAULT_SETTINGS.voyageKeySecret;
		Object.assign(this.settings, lintOptionsFrom(this.settings));
	}

	/** Saves settings and tells the lint store and Similar notes; pass `affectsResults: false` for a setting the lint doesn't read. */
	async saveSettings({ affectsResults = true }: { affectsResults?: boolean } = {}) {
		const saved = this.saveData(this.settings);
		// Before the save finishes: the settings have already changed in memory, whether or not it succeeds.
		this.lintStore.settingsChanged({ affectsResults });
		this.similarNotes.refresh();
		await saved;
	}

	/** Saves one setting and tells the lint store in the way that setting needs. */
	async setSetting<K extends keyof CompassSettings>(key: K, value: CompassSettings[K]) {
		this.settings[key] = value;
		await this.saveSettings({ affectsResults: !NOT_LINTED.has(key) });
	}
}
