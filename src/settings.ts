import { App, normalizePath, PluginSettingTab, Setting, TFolder } from 'obsidian';
import { autoRerunLintChanged, lintOptionsChanged, mainNotesFolderChanged } from './commands/lint';
import type CompassPlugin from './main';
import type { TitleHeadingMode } from './rules/lint';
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

		this.displayOptionalChecks(containerEl);
	}

	/** Optional lint checks: off unless the user turns them on, separate from the Folgezettel ID rules. */
	private displayOptionalChecks(containerEl: HTMLElement): void {
		const settings = this.plugin.settings;
		new Setting(containerEl)
			.setName('Optional lint checks')
			.setDesc(
				"These checks are off unless you turn them on. They're personal preferences, separate from the Folgezettel ID rules (N1–N7).",
			)
			.setHeading();

		new Setting(containerEl)
			.setName('Title heading')
			.setDesc(
				"Check that a main note's heading matches the title in its filename (O1). If present: a note with no heading passes. Required: every note with a title needs a matching heading.",
			)
			.addDropdown((dropdown) =>
				dropdown
					.addOptions(TITLE_HEADING_LABELS)
					.setValue(settings.titleHeading)
					.onChange(async (value) => {
						settings.titleHeading = value as TitleHeadingMode;
						await this.plugin.saveSettings();
						lintOptionsChanged(this.plugin);
						this.display();
					}),
			);

		if (settings.titleHeading === 'off') return;

		new Setting(containerEl)
			.setName('Only count # headings')
			.setDesc(
				"Count a note's first heading only if it is a # heading, so a note that starts with ## or lower has no heading. Turn off to count the first heading of any level.",
			)
			.addToggle((toggle) =>
				toggle.setValue(settings.onlyCountH1Headings).onChange(async (value) => {
					settings.onlyCountH1Headings = value;
					await this.plugin.saveSettings();
					lintOptionsChanged(this.plugin);
				}),
			);

		new Setting(containerEl)
			.setName('Allow ID in heading')
			.setDesc("Don't flag a main note whose heading includes its ID.")
			.addToggle((toggle) =>
				toggle.setValue(settings.allowIdInHeading).onChange(async (value) => {
					settings.allowIdInHeading = value;
					await this.plugin.saveSettings();
					lintOptionsChanged(this.plugin);
				}),
			);
	}
}

const TITLE_HEADING_LABELS: Record<TitleHeadingMode, string> = {
	off: 'Off',
	'if-present': 'If present',
	required: 'Required',
};
