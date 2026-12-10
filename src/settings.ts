import { App, normalizePath, Platform, PluginSettingTab, Setting, SettingGroup, TFolder } from 'obsidian';
import type CompassPlugin from './main';
import type { LintOptions, TitleHeadingMode } from './rules/title-heading';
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
		this.displayCoreSettings(containerEl);
		this.displayOptionalChecks(containerEl);
	}

	private displayCoreSettings(containerEl: HTMLElement): void {
		/** Shown only while **Lint automatically** is on; hiding it keeps its value. Never on mobile, which has no status bar. */
		let statusBarSetting: Setting | null = null;
		const group = new SettingGroup(containerEl)
			.addSetting((setting) => {
				setting
					.setName('Main notes folder')
					.setDesc('Folder that holds your main notes. Leave empty to use the vault root.')
					.addText((text) => {
						text
							.setPlaceholder('main')
							.setValue(this.plugin.settings.mainNotesFolder)
							.onChange(async (value) => {
								this.plugin.settings.mainNotesFolder = normalizeFolderPath(value);
								await this.plugin.saveSettings();
							});
						new FolderSuggest(this.app, text.inputEl);
					});
			})
			.addSetting((setting) => {
				setting
					.setName('Lint automatically')
					.setDesc('Lint main notes when Obsidian starts, and again when a main note or setting changes. Turn off to lint only when you ask.')
					.addToggle((toggle) =>
						toggle.setValue(this.plugin.settings.autoLint).onChange(async (value) => {
							this.plugin.settings.autoLint = value;
							// Turning it off changes no result, so it leaves a current run current.
							await this.plugin.saveSettings({ relint: value });
							statusBarSetting?.settingEl.toggle(value);
						}),
					);
			});

		if (Platform.isMobile) return;
		group.addSetting((setting) => {
			statusBarSetting = setting;
			setting
				.setName('Show in status bar')
				.setDesc("Show the vault's lint issue count in the status bar. Select it to open the Compass panel.")
				.addToggle((toggle) =>
					toggle.setValue(this.plugin.settings.showInStatusBar).onChange(async (value) => {
						this.plugin.settings.showInStatusBar = value;
						await this.plugin.saveSettings({ relint: false });
					}),
				);
			setting.settingEl.toggle(this.plugin.settings.autoLint);
		});
	}

	/** Optional lint checks: off unless the user turns them on, separate from the Dotted Folgezettel ID rules. */
	private displayOptionalChecks(containerEl: HTMLElement): void {
		const settings = this.plugin.settings;
		/** Title heading's sub-settings, shown only while it isn't off. */
		const titleHeadingSettings: Setting[] = [];
		const showTitleHeadingSettings = () => {
			for (const setting of titleHeadingSettings) setting.settingEl.toggle(settings.titleHeading !== 'off');
		};
		new SettingGroup(containerEl)
			.setHeading('Optional lint checks')
			.addSetting((setting) => {
				setting
					.setName('Title heading')
					.setDesc(
						"Check that a main note's heading matches the title in its filename (O1). If present: skip notes with no heading. Required: every titled note needs one.",
					)
					.addDropdown((dropdown) =>
						dropdown
							.addOptions(TITLE_HEADING_LABELS)
							.setValue(settings.titleHeading)
							.onChange(async (value) => {
								await this.saveLintOption('titleHeading', value as TitleHeadingMode);
								showTitleHeadingSettings();
							}),
					);
			})
			.addSetting((setting) => {
				titleHeadingSettings.push(setting);
				setting
					.setName('Only count # headings')
					.setDesc('Ignore a first heading of ## or lower. Turn off to count a first heading of any level.')
					.addToggle((toggle) =>
						toggle
							.setValue(settings.onlyCountH1Headings)
							.onChange((value) => this.saveLintOption('onlyCountH1Headings', value)),
					);
			})
			.addSetting((setting) => {
				titleHeadingSettings.push(setting);
				setting
					.setName('Allow ID in heading')
					.setDesc("Don't flag a heading that includes the note's ID.")
					.addToggle((toggle) =>
						toggle
							.setValue(settings.allowIdInHeading)
							.onChange((value) => this.saveLintOption('allowIdInHeading', value)),
					);
			});
		showTitleHeadingSettings();
	}

	/** Saves one lint option. */
	private async saveLintOption<K extends keyof LintOptions>(key: K, value: LintOptions[K]): Promise<void> {
		const options: LintOptions = this.plugin.settings;
		options[key] = value;
		await this.plugin.saveSettings();
	}
}

const TITLE_HEADING_LABELS: Record<TitleHeadingMode, string> = {
	off: 'Off',
	'if-present': 'If present',
	required: 'Required',
};
