import { App, normalizePath, Platform, PluginSettingTab, SecretComponent, Setting, SettingDefinitionItem, TFolder } from 'obsidian';
import type CompassPlugin from './main';
import { TITLE_HEADING_MODES, type TitleHeadingMode } from 'dotted-folgezettel';
import type { CompassSettings } from './settings-defaults';
import { INDEX_FOLDER } from './utils/constants';
import { areFoldersSame, NO_FOLDER, NoteFolders, renamedFolderPath, VAULT_ROOT } from './utils/folder-path';

export { DEFAULT_SETTINGS } from './settings-defaults';
export type { CompassSettings } from './settings-defaults';

export function normalizeFolderPath(path: string): string {
	const trimmed = path.trim();
	// Keep the two special values as they are: normalizePath would turn them into each other.
	if (trimmed === NO_FOLDER || trimmed === VAULT_ROOT) return trimmed;
	return normalizePath(trimmed);
}

/** Keeps both folder settings pointing at their folders when one, or a folder above it, is renamed or moved. */
export function followFolderRenames(plugin: CompassPlugin): void {
	plugin.registerEvent(
		plugin.app.vault.on('rename', (file, oldPath) => {
			if (!(file instanceof TFolder)) return;
			const { settings } = plugin;
			const mainNotesFolder = renamedFolderPath(settings.mainNotesFolder, oldPath, file.path);
			const sleepingFolder = renamedFolderPath(settings.sleepingFolder, oldPath, file.path);
			if (mainNotesFolder === null && sleepingFolder === null) return;
			settings.mainNotesFolder = mainNotesFolder ?? settings.mainNotesFolder;
			settings.sleepingFolder = sleepingFolder ?? settings.sleepingFolder;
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
						desc: 'Folder that holds your main notes. Compass lints nothing until it is set. Enter / to use the whole vault.',
						control: {
							type: 'folder',
							key: 'mainNotesFolder',
							placeholder: 'main',
							validate: (value) => this.sameFolderError('mainNotesFolder', value),
						},
					},
					{
						name: 'Sleeping folder',
						desc: 'Folder for notes with no place among your main notes yet. Use "Put to sleep" to move a note there. Compass never lints its notes, in subfolders too.',
						control: {
							type: 'folder',
							key: 'sleepingFolder',
							placeholder: 'sleeping',
							validate: (value) => this.sameFolderError('sleepingFolder', value),
						},
					},
					// Left out on mobile, which has no status bar, so settings search can't find it there either.
					...(Platform.isMobile
						? []
						: [
								{
									name: 'Show in status bar',
									desc: "Show the vault's lint issue count in the status bar. Select it to open the Compass panel.",
									control: { type: 'toggle', key: 'showInStatusBar' },
								} satisfies SettingDefinitionItem<keyof CompassSettings>,
							]),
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
			{
				// Always shown in full, so the user can read what is sent, and to whom, before turning it on.
				type: 'group',
				heading: 'Similar notes',
				items: [
					{
						name: 'Find similar notes',
						desc: "Compare notes by meaning with Voyage, an online service. While this is on, Compass sends the text of your main notes and sleeping notes to Voyage. Off: nothing is sent. Not finished: this version gets your notes ready, but can't show similar notes yet.",
						control: { type: 'toggle', key: 'similarNotes' },
					},
					{
						name: 'Voyage key',
						desc: "The API key of your own Voyage account, kept in Obsidian's secret storage on this device and never in the settings file. Voyage trains its models on what it is sent unless you opt out in your Voyage account, under Terms of Service. Opting out needs a payment card on file.",
						render: (setting) => this.renderVoyageKey(setting),
					},
					{
						name: 'Index folder',
						desc: `Compass keeps what Voyage returns in the ${INDEX_FOLDER} folder at the top of your vault. It is safe to delete: while Find similar notes is on, Compass makes it again, sending your notes again if need be. For Obsidian Sync to sync it, turn on "Sync all other types", or each device makes its own.`,
					},
				],
			},
		];
	}

	/**
	 * Lets the user pick or add the secret that holds their key. Compass saves only the secret's name, which
	 * syncs, so when this device has no secret of that name the row says which name to use: Obsidian's
	 * control doesn't show it. Returns the row's cleanup.
	 */
	private renderVoyageKey(setting: Setting): () => void {
		const { similarNotes } = this.plugin;
		const hint = setting.descEl.createDiv({ cls: 'compass-missing-key' });
		const showHint = () => {
			const name = similarNotes.missingKey;
			hint.setText(name && `This device has no key named "${name}". Add yours under that name, to match your other devices.`);
		};
		showHint();
		setting.addComponent((el) =>
			// Not a `secret` control, which needs Obsidian 1.13.2.
			new SecretComponent(this.app, el)
				.setValue(this.plugin.settings.voyageKeySecret)
				.onChange((name) => void this.setControlValue('voyageKeySecret', name ?? '')),
		);
		return similarNotes.onStateChange(showHint);
	}

	/** Why a folder setting can't be `value`: it is the other setting's folder, and no note can be both main and asleep. */
	private sameFolderError(key: keyof NoteFolders, value: string): string | undefined {
		const { mainNotesFolder, sleepingFolder } = this.plugin.settings;
		const folders = { mainNotesFolder, sleepingFolder, [key]: normalizeFolderPath(value) };
		if (!areFoldersSame(folders)) return undefined;
		return key === 'sleepingFolder'
			? 'This is the main notes folder. Choose another folder for sleeping notes.'
			: 'This is the Sleeping folder. Choose another folder for main notes.';
	}

	/** Saves a changed control's value through the save path its setting needs. Ignores a value of the wrong type. */
	async setControlValue(key: string, value: unknown): Promise<void> {
		if (!isSettingKey(key)) return;
		const parsed = CONTROL_VALUE_PARSERS[key](value);
		if (parsed === undefined) return;
		await this.plugin.setSetting(key, parsed);
		this.refreshDomState();
	}
}

type ControlValueParsers = { [K in keyof CompassSettings]: (value: unknown) => CompassSettings[K] | undefined };

const asFolder = (value: unknown) => (typeof value === 'string' ? normalizeFolderPath(value) : undefined);

const asBoolean = (value: unknown) => (typeof value === 'boolean' ? value : undefined);

/** Turns a control's value into its setting's value, or `undefined` if it is the wrong type. One per setting. */
const CONTROL_VALUE_PARSERS: ControlValueParsers = {
	mainNotesFolder: asFolder,
	sleepingFolder: asFolder,
	showInStatusBar: asBoolean,
	titleHeading: (value) => (TITLE_HEADING_MODES.includes(value as TitleHeadingMode) ? (value as TitleHeadingMode) : undefined),
	onlyCountH1Headings: asBoolean,
	allowIdInHeading: asBoolean,
	similarNotes: asBoolean,
	voyageKeySecret: (value) => (typeof value === 'string' ? value : undefined),
};

function isSettingKey(key: string): key is keyof CompassSettings {
	return Object.prototype.hasOwnProperty.call(CONTROL_VALUE_PARSERS, key);
}

const TITLE_HEADING_LABELS: Record<TitleHeadingMode, string> = {
	off: 'Off',
	'if-present': 'If present',
	required: 'Required',
};
