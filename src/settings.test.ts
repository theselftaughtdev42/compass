// @vitest-environment happy-dom
import './tests/support/dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type CompassPlugin from './main';
import { CompassSettingTab, DEFAULT_SETTINGS, followFolderRenames, normalizeFolderPath } from './settings';
import { SimilarNotes } from './similar-notes/similar-notes';
import { similarNotesDeps } from './tests/support/similar-notes';
import { Platform, SecretComponent, TFile, TFolder } from './tests/support/obsidian';

function fakePlugin(settings = {}) {
	const renames: ((file: unknown, oldPath: string) => void)[] = [];
	const pluginSettings = { ...DEFAULT_SETTINGS, ...settings };
	const secrets: string[] = [];
	const plugin = {
		settings: pluginSettings,
		similarNotes: new SimilarNotes(
			similarNotesDeps({ settings: () => pluginSettings, hasSecret: (name) => secrets.includes(name) }),
		),
		app: {
			vault: {
				on: (_: string, cb: (file: unknown, oldPath: string) => void) => (renames.push(cb), cb),
			},
		},
		registerEvent: vi.fn(),
		saveSettings: vi.fn(async () => {}),
		setSetting: vi.fn(async () => {}),
	};
	const rename = (file: unknown, oldPath: string) => renames.forEach((cb) => cb(file, oldPath));
	return { plugin, asPlugin: plugin as unknown as CompassPlugin, rename, secrets };
}

describe('normalizeFolderPath', () => {
	it('trims and normalizes a folder path', () => {
		expect(normalizeFolderPath('  Zettel//Main/ ')).toBe('Zettel/Main');
	});

	it('keeps the no-folder and vault-root values apart', () => {
		expect(normalizeFolderPath('  ')).toBe('');
		expect(normalizeFolderPath(' / ')).toBe('/');
	});
});

describe('followFolderRenames', () => {
	it('follows a rename of the folder or a folder above it, and saves', () => {
		const { plugin, asPlugin, rename } = fakePlugin({ mainNotesFolder: 'Zettel/Main' });
		followFolderRenames(asPlugin);
		expect(plugin.registerEvent).toHaveBeenCalledTimes(1);
		rename(new TFolder('Notes'), 'Zettel');
		expect(plugin.settings.mainNotesFolder).toBe('Notes/Main');
		rename(new TFolder('Notes/Primary'), 'Notes/Main');
		expect(plugin.settings.mainNotesFolder).toBe('Notes/Primary');
		expect(plugin.saveSettings).toHaveBeenCalledTimes(2);
	});

	it('follows the Sleeping folder, and saves once when a rename moves both folders', () => {
		const { plugin, asPlugin, rename } = fakePlugin({ mainNotesFolder: 'Zettel/Main', sleepingFolder: 'Zettel/Sleeping' });
		followFolderRenames(asPlugin);
		rename(new TFolder('Zettel/Resting'), 'Zettel/Sleeping');
		expect(plugin.settings).toMatchObject({ mainNotesFolder: 'Zettel/Main', sleepingFolder: 'Zettel/Resting' });
		expect(plugin.saveSettings).toHaveBeenCalledTimes(1);
		rename(new TFolder('Notes'), 'Zettel');
		expect(plugin.settings).toMatchObject({ mainNotesFolder: 'Notes/Main', sleepingFolder: 'Notes/Resting' });
		expect(plugin.saveSettings).toHaveBeenCalledTimes(2);
	});

	it('ignores files and unrelated folders', () => {
		const { plugin, asPlugin, rename } = fakePlugin({ mainNotesFolder: 'Main' });
		followFolderRenames(asPlugin);
		rename(new TFile('Other.md'), 'Main');
		rename(new TFolder('Elsewhere'), 'Archive');
		expect(plugin.settings.mainNotesFolder).toBe('Main');
		expect(plugin.saveSettings).not.toHaveBeenCalled();
	});
});

describe('CompassSettingTab', () => {
	afterEach(() => {
		Platform.isMobile = false;
	});

	function tab(settings = {}) {
		const { plugin, asPlugin, secrets } = fakePlugin(settings);
		const settingTab = new CompassSettingTab({} as never, asPlugin);
		const refresh = vi.spyOn(settingTab, 'refreshDomState');
		const items = () => settingTab.getSettingDefinitions().flatMap((group) => ('items' in group ? group.items : []));
		const item = (name: string) => items().find((i) => i && 'name' in i && i.name === name) as
				| {
						desc?: string;
						render?: (setting: unknown) => () => void;
						visible?: () => boolean;
						control?: { validate?: (value: string) => string | undefined };
				  }
				| undefined;
		/** Draws the **Voyage key** row, as Obsidian does. */
		const renderKey = () => {
			const descEl = document.createElement('div');
			const cleanup = item('Voyage key')?.render?.({ descEl, addComponent: (build: (el: HTMLElement) => unknown) => build(descEl) });
			return { descEl, cleanup, secret: SecretComponent.created.splice(0)[0] };
		};
		return { plugin, settingTab, refresh, items, item, renderKey, secrets };
	}

	it('has no setting for automatic linting', () => {
		const { item } = tab();
		expect(item('Lint automatically')).toBeUndefined();
	});

	it('shows the status bar setting on desktop only, whatever was saved by an older version', () => {
		const { item } = tab({ autoLint: false });
		expect(item('Show in status bar')).toBeDefined();
		expect(item('Show in status bar')?.visible).toBeUndefined();
		Platform.isMobile = true;
		expect(item('Show in status bar')).toBeUndefined();
	});

	it('shows the title heading options only while the check is on', () => {
		const { plugin, item } = tab();
		expect(item('Only count # headings')?.visible?.()).toBe(false);
		expect(item('Allow ID in heading')?.visible?.()).toBe(false);
		plugin.settings.titleHeading = 'if-present';
		expect(item('Only count # headings')?.visible?.()).toBe(true);
		expect(item('Allow ID in heading')?.visible?.()).toBe(true);
	});

	it('saves a control value as its setting, normalizing the folder', async () => {
		const { plugin, settingTab, refresh } = tab();
		await settingTab.setControlValue('mainNotesFolder', ' Main/ ');
		expect(plugin.setSetting).toHaveBeenLastCalledWith('mainNotesFolder', 'Main');
		await settingTab.setControlValue('sleepingFolder', ' Sleeping/ ');
		expect(plugin.setSetting).toHaveBeenLastCalledWith('sleepingFolder', 'Sleeping');
		await settingTab.setControlValue('titleHeading', 'required');
		expect(plugin.setSetting).toHaveBeenLastCalledWith('titleHeading', 'required');
		await settingTab.setControlValue('showInStatusBar', false);
		expect(plugin.setSetting).toHaveBeenLastCalledWith('showInStatusBar', false);
		expect(refresh).toHaveBeenCalledTimes(4);
	});

	it('says what Similar notes sends, to whom and how to opt out, whether or not it is on', () => {
		for (const similarNotes of [false, true]) {
			const { item } = tab({ similarNotes });
			expect(item('Find similar notes')?.desc).toContain('sends the text of your main notes and sleeping notes to Voyage');
			expect(item('Find similar notes')?.desc).toContain('any other note only when you ask about it');
			const key = item('Voyage key')?.desc;
			expect(key).toContain('trains its models on what it is sent unless you opt out');
			expect(key).toContain('payment card');
			const index = item('Index folder')?.desc;
			expect(index).toContain('safe to delete');
			expect(index).toContain('Sync all other types');
		}
	});

	it('saves the name of the chosen secret, and none when it is cleared', async () => {
		const { plugin, renderKey } = tab({ voyageKeySecret: 'old' });
		const { secret } = renderKey();
		expect(secret?.value).toBe('old');
		secret?.pick('voyage');
		expect(plugin.setSetting).toHaveBeenLastCalledWith('voyageKeySecret', 'voyage');
		secret?.pick(null);
		expect(plugin.setSetting).toHaveBeenLastCalledWith('voyageKeySecret', '');
	});

	it('says which name to add the key under while this device lacks it', () => {
		const { plugin, renderKey, secrets } = tab({ voyageKeySecret: 'voyage' });
		const { descEl, cleanup } = renderKey();
		expect(descEl.textContent).toContain('This device has no key named "voyage". Add yours under that name');
		secrets.push('voyage');
		plugin.similarNotes.refresh();
		expect(descEl.textContent).toBe('');
		cleanup?.();
		secrets.pop();
		plugin.similarNotes.refresh();
		expect(descEl.textContent).toBe('');
	});

	it('names no key when none is chosen', () => {
		expect(tab().renderKey().descEl.textContent).toBe('');
	});

	it('turns Similar notes on and off, ignoring a value of the wrong type', async () => {
		const { plugin, settingTab } = tab();
		await settingTab.setControlValue('similarNotes', true);
		expect(plugin.setSetting).toHaveBeenLastCalledWith('similarNotes', true);
		await settingTab.setControlValue('similarNotes', 'yes');
		expect(plugin.setSetting).toHaveBeenCalledTimes(1);
	});

	it('refuses the same folder for both folder settings, whichever is set first', () => {
		const { plugin, item } = tab({ mainNotesFolder: 'Main' });
		const validate = (name: string, value: string) => item(name)?.control?.validate?.(value);
		expect(validate('Sleeping folder', ' Main/ ')).toContain('This is the main notes folder');
		expect(validate('Sleeping folder', 'Main/Sleeping')).toBeUndefined();
		expect(validate('Sleeping folder', '')).toBeUndefined();
		Object.assign(plugin.settings, { mainNotesFolder: '', sleepingFolder: 'Sleeping' });
		expect(validate('Main notes folder', 'Sleeping')).toContain('This is the Sleeping folder');
		expect(validate('Main notes folder', '/')).toBeUndefined();
		plugin.settings.sleepingFolder = '';
		expect(validate('Main notes folder', '')).toBeUndefined();
	});

	it('ignores an unknown key or a value of the wrong type', async () => {
		const { plugin, settingTab, refresh } = tab();
		await settingTab.setControlValue('nope', true);
		await settingTab.setControlValue('toString', true);
		await settingTab.setControlValue('mainNotesFolder', 3);
		await settingTab.setControlValue('showInStatusBar', 'yes');
		await settingTab.setControlValue('titleHeading', 'always');
		expect(plugin.setSetting).not.toHaveBeenCalled();
		expect(refresh).not.toHaveBeenCalled();
	});
});
