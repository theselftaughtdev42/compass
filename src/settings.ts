import { App, normalizePath, Platform, PluginSettingTab, SettingDefinitionItem, TFolder } from 'obsidian';
import type CompassPlugin from './main';
import type { LintOptions, TitleHeadingMode } from './rules/title-heading';
import { renamedFolderPath } from './utils/folder-path';

export { DEFAULT_SETTINGS } from './settings-defaults';
export type { CompassSettings } from './settings-defaults';
import type { CompassSettings } from './settings-defaults';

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

	getSettingDefinitions(): SettingDefinitionItem<keyof CompassSettings>[] {
		const settings = this.plugin.settings;
		return [
			{
				type: 'group',
				items: [
					{
						name: 'Main notes folder',
						desc: 'Folder that holds your main notes. Leave empty to use the vault root.',
						control: { type: 'folder', key: 'mainNotesFolder', placeholder: 'main' },
					},
					{
						name: 'Lint automatically',
						desc: 'Lint main notes when Obsidian starts, and again when a main note or setting changes. Turn off to lint only when you ask.',
						control: { type: 'toggle', key: 'autoLint' },
					},
					{
						name: 'Show in status bar',
						desc: "Show the vault's lint issue count in the status bar. Select it to open the Compass panel.",
						control: { type: 'toggle', key: 'showInStatusBar' },
						// Hiding it keeps its value. Never on mobile, which has no status bar.
						visible: () => !Platform.isMobile && settings.autoLint,
					},
				],
			},
			{
				// Optional lint checks: off unless the user turns them on, separate from the Dotted Folgezettel ID rules.
				type: 'group',
				heading: 'Optional lint checks',
				items: [
					{
						name: 'Title heading',
						desc: "Check that a main note's heading matches the title in its filename (O1). If present: skip notes with no heading. Required: every titled note needs one.",
						control: { type: 'dropdown', key: 'titleHeading', options: TITLE_HEADING_LABELS },
					},
					{
						name: 'Only count # headings',
						desc: 'Ignore a first heading of ## or lower. Turn off to count a first heading of any level.',
						control: { type: 'toggle', key: 'onlyCountH1Headings' },
						visible: () => settings.titleHeading !== 'off',
					},
					{
						name: 'Allow ID in heading',
						desc: "Don't flag a heading that includes the note's ID.",
						control: { type: 'toggle', key: 'allowIdInHeading' },
						visible: () => settings.titleHeading !== 'off',
					},
				],
			},
		];
	}

	async setControlValue(key: string, value: unknown): Promise<void> {
		const settings = this.plugin.settings;
		switch (key as keyof CompassSettings) {
			case 'mainNotesFolder':
				settings.mainNotesFolder = normalizeFolderPath(value as string);
				await this.plugin.saveSettings();
				break;
			case 'autoLint':
				await this.plugin.setAutoLint(value as boolean);
				break;
			case 'showInStatusBar':
				settings.showInStatusBar = value as boolean;
				await this.plugin.saveSettings({ affectsResults: false });
				break;
			case 'titleHeading':
				await this.saveLintOption('titleHeading', value as TitleHeadingMode);
				break;
			case 'onlyCountH1Headings':
			case 'allowIdInHeading':
				await this.saveLintOption(key as 'onlyCountH1Headings' | 'allowIdInHeading', value as boolean);
				break;
		}
		this.refreshDomState();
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
