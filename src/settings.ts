import { App, normalizePath, PluginSettingTab, Setting, TFolder } from 'obsidian';
import { autoRerunLintChanged, lintOptionsChanged, mainNotesFolderChanged } from './commands/lint';
import type CompassPlugin from './main';
import { FolderSuggest } from './ui/folder-suggest';
import { renamedFolderPath } from './utils/folder-path';

export { DEFAULT_SETTINGS } from './settings-defaults';
export type { CompassSettings } from './settings-defaults';

export function normalizeFolderPath(path: string): string {
	const trimmed = path.trim();
	if (trimmed === '' || trimmed === '/') return '';
	return normalizePath(trimmed);
}

/** Keeps the main notes folder setting pointing at its folder when it, or a folder above it, is renamed. */
export function followMainNotesFolderRenames(plugin: CompassPlugin): void {
	plugin.registerEvent(
		plugin.app.vault.on('rename', (file, oldPath) => {
			if (!(file instanceof TFolder)) return;
			const renamed = renamedFolderPath(plugin.settings.mainNotesFolder, oldPath, file.path);
			if (renamed === null) return;
			plugin.settings.mainNotesFolder = renamed;
			void plugin.saveSettings();
			mainNotesFolderChanged(plugin);
		}),
	);
}

export class CompassSettingTab extends PluginSettingTab {
	plugin: CompassPlugin;

	constructor(app: App, plugin: CompassPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		new Setting(containerEl)
			.setName('Main notes folder')
			.setDesc('Folder that holds your main notes. Leave empty to use the vault root.')
			.addText((text) => {
				text
					.setPlaceholder('main')
					.setValue(this.plugin.settings.mainNotesFolder)
					.onChange(async (value) => {
						this.plugin.settings.mainNotesFolder = normalizeFolderPath(value);
						await this.plugin.saveSettings();
						mainNotesFolderChanged(this.plugin);
					});
				new FolderSuggest(this.app, text.inputEl);
			});

		new Setting(containerEl)
			.setName('Auto re-run lint')
			.setDesc('While the lint panel is open, re-lint when a main note changes.')
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.autoRerunLint).onChange(async (value) => {
					this.plugin.settings.autoRerunLint = value;
					await this.plugin.saveSettings();
					autoRerunLintChanged(this.plugin);
				}),
			);

		new Setting(containerEl)
			.setName('Allow ID in heading')
			.setDesc("Don't flag a main note whose heading includes its ID.")
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.allowIdInHeading).onChange(async (value) => {
					this.plugin.settings.allowIdInHeading = value;
					await this.plugin.saveSettings();
					lintOptionsChanged(this.plugin);
				}),
			);
	}
}
