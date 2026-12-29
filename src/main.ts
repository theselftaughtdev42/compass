import { Notice, Plugin } from 'obsidian';
import { registerLint } from './commands/lint';
import { registerNoteCreation } from './create/new-note';
import { askToEstablish } from './establish/establish';
import type { LintStore } from './lint/lint-store';
import {
	CompassSettings,
	CompassSettingTab,
	DEFAULT_SETTINGS,
	followFolderRenames,
	normalizeFolderPath,
} from './settings';
import { lintOptionsFrom } from './settings-defaults';
import { mainNoteFiles } from './lint/vault-notes';
import { registerFindSimilarNotes } from './similar-notes/ask';
import { createNoteIndex, watchVault } from './similar-notes/create-note-index';
import type { NoteIndex } from './similar-notes/note-index';
import { SimilarNotes } from './similar-notes/similar-notes';
import { putToSleep, registerPutToSleep } from './sleep/put-to-sleep';
import { stoppedText } from './ui/similar-notes-tab';
import { foldersKey, noteKind } from './utils/folder-path';

/** The settings the lint doesn't read, so changing one never re-lints. */
const NOT_LINTED: ReadonlySet<keyof CompassSettings> = new Set(['showInStatusBar', 'similarNotes', 'voyageKeySecret']);

export default class CompassPlugin extends Plugin {
	settings!: CompassSettings;
	similarNotes!: SimilarNotes;
	noteIndex!: NoteIndex;
	private lintStore?: LintStore;

	async onload() {
		await this.loadSettings();
		this.addSettingTab(new CompassSettingTab(this.app, this));
		this.createSimilarNotes();
		const lintStore = registerLint(this);
		this.lintStore = lintStore;
		this.register(lintStore.onStateChange(() => this.refreshSimilarNotes()));
		this.noteIndex.refresh();
		// Not before: Obsidian fires `create` for every file as it loads the vault.
		this.app.workspace.onLayoutReady(() => watchVault(this.app, this, this.noteIndex, () => this.settings));
		registerNoteCreation(this);
		registerPutToSleep(this);
		registerFindSimilarNotes(this);
		followFolderRenames(this);
	}

	onunload() {}

	/** Before the lint store, as registering the Compass panel can draw one straight away, which needs both of these. */
	private createSimilarNotes(): void {
		const { secretStorage } = this.app;
		const readKey = (name: string) => secretStorage.getSecret(name)?.trim() ?? '';
		const key = () => (this.similarNotes.state === 'has-key' ? readKey(this.settings.voyageKeySecret) : null);
		this.similarNotes = new SimilarNotes({
			settings: () => this.settings,
			hasSecret: (name) => readKey(name) !== '',
			index: () => this.noteIndex,
			folders: () => foldersKey(this.settings),
			key,
			lintState: () => this.lintStore?.state ?? 'pending',
			noteKind: (path) => (this.app.vault.getFileByPath(path) ? noteKind(path, this.settings) : null),
			mainNoteNames: () => (mainNoteFiles(this.app, this.settings) ?? []).map((file) => file.basename),
			putToSleep: (path) => {
				const note = this.app.vault.getFileByPath(path);
				if (note) void putToSleep(this, note);
			},
			establish: (path, beside) => {
				const note = this.app.vault.getFileByPath(path);
				const besideNote = beside === null ? null : this.app.vault.getFileByPath(beside);
				// Either may have been deleted since the panel was drawn, which it is about to show.
				if (note && (beside === null || besideNote)) void askToEstablish(this, note, besideNote);
			},
		});
		this.noteIndex = createNoteIndex(this.app, {
			folders: () => this.settings,
			key,
			lintState: () => this.lintStore?.state ?? 'pending',
			onStopped: (reason) => new Notice(`Similar notes: ${stoppedText(reason)}`),
		});
		this.register(() => this.noteIndex.dispose());
		this.register(this.noteIndex.onStateChange(() => this.similarNotes.refresh()));
		// Obsidian doesn't document this event. Without it, a key added or deleted in Obsidian's own
		// settings would show only once a Compass setting changes.
		this.registerEvent(secretStorage.on('changed', () => this.refreshSimilarNotes()));
	}

	/** Tells Similar notes that settings, secrets or the lint state may have changed. The index first, as the panel draws both when told. */
	private refreshSimilarNotes(): void {
		this.noteIndex.refresh();
		this.similarNotes.refresh();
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
		this.lintStore?.settingsChanged({ affectsResults });
		this.refreshSimilarNotes();
		await saved;
	}

	/** Saves one setting and tells the lint store in the way that setting needs. */
	async setSetting<K extends keyof CompassSettings>(key: K, value: CompassSettings[K]) {
		this.settings[key] = value;
		await this.saveSettings({ affectsResults: !NOT_LINTED.has(key) });
	}
}
