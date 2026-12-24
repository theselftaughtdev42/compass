import { beforeEach, describe, expect, it, vi } from 'vitest';
import CompassPlugin from './main';
import { DEFAULT_SETTINGS } from './settings-defaults';

const store = { settingsChanged: vi.fn(), autoLintChanged: vi.fn() };
vi.mock('./commands/lint', () => ({ registerLint: vi.fn(() => store) }));
vi.mock('./create/new-note', () => ({ registerNoteCreation: vi.fn() }));
vi.mock('./sleep/put-to-sleep', () => ({ registerPutToSleep: vi.fn() }));

/** A loaded plugin over saved `data`, with a vault that can fire renames. */
async function load(data: unknown = null) {
	const renames: ((file: unknown, oldPath: string) => void)[] = [];
	const app = {
		vault: {
			on: (name: string, cb: (file: unknown, oldPath: string) => void) => {
				if (name === 'rename') renames.push(cb);
				return cb;
			},
		},
	};
	const plugin = new CompassPlugin(app as never, {} as never);
	const fake = plugin as unknown as { data: unknown; addSettingTab: () => void };
	fake.data = data;
	fake.addSettingTab = vi.fn();
	await plugin.onload();
	return { plugin, saved: () => fake.data, renames };
}

beforeEach(() => vi.clearAllMocks());

describe('loadSettings', () => {
	it('starts from the defaults', async () => {
		const { plugin } = await load();
		expect(plugin.settings).toEqual(DEFAULT_SETTINGS);
	});

	it('keeps valid saved settings', async () => {
		const saved = {
			mainNotesFolder: 'Zettel/Main',
			sleepingFolder: 'Zettel/Sleeping',
			autoLint: false,
			showInStatusBar: false,
			titleHeading: 'required',
			onlyCountH1Headings: false,
			allowIdInHeading: true,
		};
		expect((await load(saved)).plugin.settings).toEqual(saved);
	});

	it('repairs hand-edited or invalid values', async () => {
		const { plugin } = await load({
			mainNotesFolder: ' Main/ ',
			sleepingFolder: ' Sleeping/ ',
			autoLint: 'no',
			showInStatusBar: 0,
			titleHeading: 'always',
			allowIdInHeading: 'yes',
		});
		expect(plugin.settings).toEqual({ ...DEFAULT_SETTINGS, mainNotesFolder: 'Main', sleepingFolder: 'Sleeping' });
		expect((await load({ mainNotesFolder: 3 })).plugin.settings.mainNotesFolder).toBe('');
		expect((await load({ sleepingFolder: null })).plugin.settings.sleepingFolder).toBe('');
		expect((await load({ mainNotesFolder: ' / ' })).plugin.settings.mainNotesFolder).toBe('/');
	});
});

describe('setSetting', () => {
	it('saves a lint setting and asks the store to re-lint', async () => {
		const { plugin, saved } = await load();
		await plugin.setSetting('titleHeading', 'required');
		expect(saved()).toMatchObject({ titleHeading: 'required' });
		expect(store.settingsChanged).toHaveBeenCalledWith({ affectsResults: true });
	});

	it('saves the Sleeping folder and asks the store to re-lint', async () => {
		const { plugin, saved } = await load();
		await plugin.setSetting('sleepingFolder', 'Sleeping');
		expect(saved()).toMatchObject({ sleepingFolder: 'Sleeping' });
		expect(store.settingsChanged).toHaveBeenCalledWith({ affectsResults: true });
	});

	it('saves the status bar setting without touching lint results', async () => {
		const { plugin, saved } = await load();
		await plugin.setSetting('showInStatusBar', false);
		expect(saved()).toMatchObject({ showInStatusBar: false });
		expect(store.settingsChanged).toHaveBeenCalledWith({ affectsResults: false });
	});

	it('tells the store when automatic lint is switched', async () => {
		const { plugin, saved } = await load();
		await plugin.setSetting('autoLint', false);
		expect(saved()).toMatchObject({ autoLint: false });
		expect(store.autoLintChanged).toHaveBeenCalled();
		expect(store.settingsChanged).not.toHaveBeenCalled();
	});
});
