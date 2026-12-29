import { beforeEach, describe, expect, it, vi } from 'vitest';
import CompassPlugin from './main';
import { DEFAULT_SETTINGS } from './settings-defaults';

const store = { settingsChanged: vi.fn(), onStateChange: vi.fn(() => () => {}), state: 'has-issues' };
vi.mock('./commands/lint', () => ({ registerLint: vi.fn(() => store) }));
vi.mock('./establish/establish', () => ({ askToEstablish: vi.fn() }));
vi.mock('./create/new-note', () => ({ registerNoteCreation: vi.fn() }));
vi.mock('./sleep/put-to-sleep', () => ({ registerPutToSleep: vi.fn() }));
vi.mock('./similar-notes/ask', () => ({ registerFindSimilarNotes: vi.fn() }));

/** A loaded plugin over saved `data`, with a vault that can fire renames. */
async function load(data: unknown = null, secrets: string[] = []) {
	const renames: ((file: unknown, oldPath: string) => void)[] = [];
	const secretListeners: (() => void)[] = [];
	const app = {
		secretStorage: {
			getSecret: (name: string) => (secrets.includes(name) ? ' pa-made-up\n' : null),
			on: (_: string, cb: () => void) => (secretListeners.push(cb), cb),
		},
		vault: {
			on: (name: string, cb: (file: unknown, oldPath: string) => void) => {
				if (name === 'rename') renames.push(cb);
				return cb;
			},
		},
		workspace: { onLayoutReady: (cb: () => void) => cb() },
	};
	const plugin = new CompassPlugin(app as never, {} as never);
	const fake = plugin as unknown as { data: unknown; addSettingTab: () => void };
	fake.data = data;
	fake.addSettingTab = vi.fn();
	await plugin.onload();
	const addSecret = (name: string) => {
		secrets.push(name);
		secretListeners.forEach((cb) => cb());
	};
	return { plugin, saved: () => fake.data, renames, addSecret };
}

beforeEach(() => {
	vi.clearAllMocks();
	vi.stubGlobal('window', new EventTarget());
});

describe('loadSettings', () => {
	it('starts from the defaults', async () => {
		const { plugin } = await load();
		expect(plugin.settings).toEqual(DEFAULT_SETTINGS);
	});

	it('keeps valid saved settings', async () => {
		const saved = {
			mainNotesFolder: 'Zettel/Main',
			sleepingFolder: 'Zettel/Sleeping',
			showInStatusBar: false,
			titleHeading: 'required',
			onlyCountH1Headings: false,
			allowIdInHeading: true,
			similarNotes: true,
			voyageKeySecret: 'voyage',
		};
		expect((await load(saved)).plugin.settings).toEqual(saved);
	});

	it('repairs hand-edited or invalid values', async () => {
		const { plugin } = await load({
			mainNotesFolder: ' Main/ ',
			sleepingFolder: ' Sleeping/ ',
			showInStatusBar: 0,
			titleHeading: 'always',
			allowIdInHeading: 'yes',
			similarNotes: 'yes',
			voyageKeySecret: 3,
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

	it.each([
		['similarNotes', true],
		['voyageKeySecret', 'voyage'],
	] as const)('saves %s without touching lint results', async (key, value) => {
		const { plugin, saved } = await load();
		await plugin.setSetting(key, value);
		expect(saved()).toMatchObject({ [key]: value });
		expect(store.settingsChanged).toHaveBeenCalledTimes(1);
		expect(store.settingsChanged).toHaveBeenCalledWith({ affectsResults: false });
	});

	it.each(['is still in progress', 'fails'])('tells the store about the change while saving %s', async (how) => {
		const { plugin } = await load();
		const failure = new Error('disk full');
		plugin.saveData = () => (how === 'fails' ? Promise.reject(failure) : new Promise(() => {}));
		const saving = plugin.setSetting('titleHeading', 'required');
		expect(store.settingsChanged).toHaveBeenCalledWith({ affectsResults: true });
		if (how === 'fails') await expect(saving).rejects.toBe(failure);
	});

	it('leaves a saved "Lint automatically: off" in the settings file, for devices that still read it', async () => {
		const { plugin, saved } = await load({ autoLint: false });
		await plugin.setSetting('mainNotesFolder', 'Main');
		expect(saved()).toMatchObject({ autoLint: false, mainNotesFolder: 'Main' });
	});
});

describe('Similar notes', () => {
	it('starts off, and follows its settings and the secrets on this device', async () => {
		const { plugin, addSecret } = await load();
		const states: string[] = [];
		plugin.similarNotes.onStateChange(() => states.push(plugin.similarNotes.state));
		expect(plugin.similarNotes.state).toBe('off');
		await plugin.setSetting('similarNotes', true);
		await plugin.setSetting('voyageKeySecret', 'voyage');
		expect(plugin.similarNotes.missingKey).toBe('voyage');
		addSecret('voyage');
		expect(plugin.similarNotes.missingKey).toBe('');
		await plugin.setSetting('similarNotes', false);
		// Told twice that it needs a key: once with none chosen, once with the name of the missing one.
		expect(states).toEqual(['needs-key', 'needs-key', 'has-key', 'off']);
	});

	it('runs the note index only while it is on with a key, holding it up for lint issues', async () => {
		const { plugin, addSecret } = await load({ similarNotes: true, voyageKeySecret: 'voyage' });
		expect(plugin.noteIndex.state).toEqual({ kind: 'off' });
		addSecret('voyage');
		expect(plugin.noteIndex.state).toEqual({ kind: 'lint-issues' });
		await plugin.setSetting('similarNotes', false);
		expect(plugin.noteIndex.state).toEqual({ kind: 'off' });
	});

	it('looks at the note index again when the lint state changes', async () => {
		const { plugin } = await load({ similarNotes: true, voyageKeySecret: 'voyage' }, ['voyage']);
		const refresh = vi.spyOn(plugin.noteIndex, 'refresh');
		const [told] = store.onStateChange.mock.calls[0] as unknown as [() => void];
		told();
		expect(refresh).toHaveBeenCalledTimes(1);
	});
});
