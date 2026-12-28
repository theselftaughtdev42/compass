import { afterEach, describe, expect, it, vi } from 'vitest';
import type CompassPlugin from '../main';
import { DEFAULT_SETTINGS } from '../settings-defaults';
import { SimilarNotes } from '../similar-notes/similar-notes';
import { similarNotesDeps } from '../tests/support/similar-notes';
import { Notice, Platform, TFile, TFolder } from '../tests/support/obsidian';
import { addStatusBarItem } from '../ui/status-bar';
import { openCompassPanel, registerLint, toggleCompassPanel } from './lint';

// The real view builds Obsidian UI; these tests only need to tell it apart.
vi.mock('../ui/compass-view', () => ({
	COMPASS_VIEW_TYPE: 'compass',
	CompassView: class {
		selectTab = vi.fn();
		args: unknown[];
		constructor(...args: unknown[]) {
			this.args = args;
		}
	},
}));
vi.mock('../ui/status-bar', () => ({ addStatusBarItem: vi.fn() }));

const { CompassView } = (await import('../ui/compass-view')) as unknown as {
	CompassView: new () => { selectTab: (id: string) => void; args: unknown[] };
};

/** A workspace whose right sidebar can be collapsed, and which may already hold a Compass leaf. */
function setup({ panel = false, shown = true, collapsed = false, noRightLeaf = false } = {}) {
	const leftSplit = { collapsed: false };
	const rightSplit = { collapsed };
	const leaves: FakeLeaf[] = [];
	class FakeLeaf {
		view: unknown = { containerEl: { isShown: () => shown } };
		getRoot = () => rightSplit;
		detach = vi.fn(() => leaves.splice(leaves.indexOf(this), 1));
		// Like Obsidian, the leaf holds the new view at once; the open finishes later.
		setViewState = vi.fn(async ({ type }: { type: string }) => {
			this.view = Object.assign(new CompassView(), { containerEl: { isShown: () => shown } });
			if (type === 'compass') leaves.push(this);
			await Promise.resolve();
		});
	}
	if (panel) {
		const leaf = new FakeLeaf();
		leaf.view = Object.assign(new CompassView(), { containerEl: { isShown: () => shown } });
		leaves.push(leaf);
	}
	const workspace = {
		leftSplit,
		rightSplit,
		getLeavesOfType: (type: string) => (type === 'compass' ? [...leaves] : []),
		getRightLeaf: vi.fn(() => (noRightLeaf ? null : new FakeLeaf())),
		revealLeaf: vi.fn(async () => {}),
	};
	const plugin = { app: { workspace } } as unknown as CompassPlugin;
	return { plugin, workspace, leaves };
}

describe('openCompassPanel', () => {
	it('opens the panel in the right sidebar and reveals it', async () => {
		const { plugin, workspace, leaves } = setup();
		const view = await openCompassPanel(plugin);
		expect(view).toBeInstanceOf(CompassView);
		expect(leaves).toHaveLength(1);
		expect(leaves[0]?.setViewState).toHaveBeenCalledWith({ type: 'compass', active: true });
		expect(workspace.revealLeaf).toHaveBeenCalledWith(leaves[0]);
	});

	it('reveals the panel it already has instead of opening another', async () => {
		const { plugin, workspace, leaves } = setup({ panel: true });
		await openCompassPanel(plugin);
		expect(workspace.getRightLeaf).not.toHaveBeenCalled();
		expect(workspace.revealLeaf).toHaveBeenCalledWith(leaves[0]);
	});

	it('opens one panel when called twice at once', async () => {
		const { plugin, workspace, leaves } = setup();
		const [a, b] = await Promise.all([openCompassPanel(plugin), openCompassPanel(plugin)]);
		expect(a).toBe(b);
		expect(workspace.getRightLeaf).toHaveBeenCalledTimes(1);
		expect(leaves).toHaveLength(1);
	});

	it('is null when the panel leaf does not hold a loaded Compass view', async () => {
		const { plugin, workspace, leaves } = setup({ panel: true });
		const leaf = leaves[0]!;
		leaf.view = { containerEl: { isShown: () => true } };
		expect(await openCompassPanel(plugin)).toBeNull();
		expect(workspace.revealLeaf).toHaveBeenCalledWith(leaf);
	});

	it('is null when there is no right sidebar leaf to open it in', async () => {
		const { plugin, workspace } = setup({ noRightLeaf: true });
		expect(await openCompassPanel(plugin)).toBeNull();
		expect(workspace.revealLeaf).not.toHaveBeenCalled();
	});
});

describe('toggleCompassPanel', () => {
	it('opens the panel when there is none', async () => {
		const { plugin, leaves } = setup();
		expect(await toggleCompassPanel(plugin)).toBeInstanceOf(CompassView);
		expect(leaves).toHaveLength(1);
	});

	it('closes the panel when it is showing', async () => {
		const { plugin, workspace, leaves } = setup({ panel: true });
		const leaf = leaves[0];
		expect(await toggleCompassPanel(plugin)).toBeNull();
		expect(leaf?.detach).toHaveBeenCalled();
		expect(workspace.revealLeaf).not.toHaveBeenCalled();
	});

	it('reveals the panel when it is behind another tab', async () => {
		const { plugin, workspace, leaves } = setup({ panel: true, shown: false });
		await toggleCompassPanel(plugin);
		expect(leaves[0]?.detach).not.toHaveBeenCalled();
		expect(workspace.revealLeaf).toHaveBeenCalledWith(leaves[0]);
	});

	it('reveals the panel when its sidebar is collapsed', async () => {
		const { plugin, workspace, leaves } = setup({ panel: true, collapsed: true });
		await toggleCompassPanel(plugin);
		expect(leaves[0]?.detach).not.toHaveBeenCalled();
		expect(workspace.revealLeaf).toHaveBeenCalledWith(leaves[0]);
	});

	it('reuses an open in progress rather than closing the panel it is opening', async () => {
		const { plugin, leaves } = setup();
		const opening = toggleCompassPanel(plugin);
		const second = toggleCompassPanel(plugin);
		expect(second).toBe(opening);
		await opening;
		expect(leaves).toHaveLength(1);
		expect(leaves[0]?.detach).not.toHaveBeenCalled();

		// Once the open has finished, the next toggle closes the panel.
		expect(await toggleCompassPanel(plugin)).toBeNull();
		expect(leaves).toHaveLength(0);
	});
});

/** A plugin for registerLint, over a vault whose events the test fires. */
function registerSetup() {
	const { plugin, workspace, leaves } = setup();
	const handlers = new Map<string, (...args: unknown[]) => void>();
	const on = (source: string) => (name: string, cb: (...args: unknown[]) => void) => {
		handlers.set(`${source}:${name}`, cb);
		return cb;
	};
	let layoutReady: () => void = () => {};
	const commands = new Map<string, () => void>();
	const commandNames: string[] = [];
	const cleanups: (() => unknown)[] = [];
	Object.assign(plugin.app, {
		vault: { on: on('vault'), getFolderByPath: (path: string) => (path === 'Main' ? new TFolder('Main') : null) },
		metadataCache: { on: on('metadataCache') },
	});
	Object.assign(workspace, { onLayoutReady: (cb: () => void) => (layoutReady = cb) });
	const fake = Object.assign(plugin, {
		settings: { ...DEFAULT_SETTINGS, mainNotesFolder: 'Main' },
		similarNotes: new SimilarNotes(similarNotesDeps({ settings: () => DEFAULT_SETTINGS })),
		noteIndex: {},
		register: (cb: () => unknown) => cleanups.push(cb),
		registerEvent: vi.fn(),
		registerView: vi.fn(),
		addRibbonIcon: vi.fn(),
		commandNames,
		addCommand: ({ id, name, callback }: { id: string; name: string; callback: () => void }) => {
			commands.set(id, callback);
			commandNames.push(name);
		},
	});
	const store = registerLint(fake);
	const fire = (event: string, ...args: unknown[]) => handlers.get(event)?.(...args);
	return { plugin: fake, store, commands, cleanups, leaves, fire, layoutReady: () => layoutReady() };
}

describe('registerLint', () => {
	afterEach(() => {
		Platform.isMobile = false;
		vi.clearAllMocks();
	});

	it('adds the commands, keeping the IDs that hotkeys are tied to, the panel, its ribbon icon and the status bar item', () => {
		const { plugin, commands } = registerSetup();
		expect([...commands.keys()]).toEqual(['lint-note', 'lint-all-notes', 'toggle-panel']);
		expect(plugin.commandNames).toEqual(['Show lint issues for this note', 'Show lint issues for all notes', 'Toggle panel']);
		expect(plugin.registerView).toHaveBeenCalledWith('compass', expect.any(Function));
		expect(plugin.addRibbonIcon).toHaveBeenCalledWith('compass', 'Toggle Compass panel', expect.any(Function));
		expect(addStatusBarItem).toHaveBeenCalledTimes(1);
	});

	it('makes panels over the store that count only markdown files directly in the main notes folder as main notes', () => {
		const { plugin, store } = registerSetup();
		const make = vi.mocked(plugin.registerView).mock.calls[0]?.[1] as (leaf: unknown) => { args: unknown[] };
		const leaf = {};
		const args = make(leaf).args as [unknown, unknown, unknown, unknown, (file: TFile) => boolean];
		const [viewLeaf, viewStore, similarNotes, noteIndex, isMainNote] = args;
		expect(viewLeaf).toBe(leaf);
		expect(viewStore).toBe(store);
		expect(similarNotes).toBe(plugin.similarNotes);
		expect(noteIndex).toBe(plugin.noteIndex);
		expect(isMainNote(new TFile('Main/1-A.md'))).toBe(true);
		expect(isMainNote(new TFile('Main/Sub/1a-B.md'))).toBe(false);
		expect(isMainNote(new TFile('Main/pic.png'))).toBe(false);
		expect(isMainNote(new TFile('Other/2-C.md'))).toBe(false);
		plugin.settings.mainNotesFolder = 'Other';
		expect(isMainNote(new TFile('Other/2-C.md'))).toBe(true);
	});

	it('lints the main notes folder with the plugin settings as they are at each lint', async () => {
		const { plugin, store, layoutReady } = registerSetup();
		const note = new TFile('Main/1-A.md');
		Object.assign(plugin.app, {
			vault: { ...plugin.app.vault, getFolderByPath: (path: string) => (path === 'Main' ? new TFolder('Main', [note]) : null) },
			metadataCache: { ...plugin.app.metadataCache, getFileCache: () => ({ headings: [{ heading: 'Other', level: 1 }] }) },
		});
		layoutReady();
		await vi.waitFor(() => expect(store.run?.mainNotesFolder).toBe('Main'));
		expect(store.run?.issues).toEqual([]);

		plugin.settings.titleHeading = 'required';
		layoutReady();
		await vi.waitFor(() => expect(store.run?.issues.map((issue) => issue.kind)).toEqual(['title-mismatch']));
	});

	it('adds no status bar item on mobile', () => {
		Platform.isMobile = true;
		registerSetup();
		expect(addStatusBarItem).not.toHaveBeenCalled();
	});

	it('disposes the store on unload', () => {
		const { store, cleanups } = registerSetup();
		const dispose = vi.spyOn(store, 'dispose');
		cleanups.forEach((cb) => cb());
		expect(dispose).toHaveBeenCalled();
	});

	it('watches the vault only once the layout is ready, telling the store about file and folder changes', () => {
		const { plugin, store, fire, layoutReady } = registerSetup();
		const ready = vi.spyOn(store, 'layoutReady').mockImplementation(() => {});
		const changed = vi.spyOn(store, 'pathsChanged').mockImplementation(() => {});
		expect(plugin.registerEvent).not.toHaveBeenCalled();

		const renamed = vi.spyOn(store, 'pathRenamed').mockImplementation(() => {});
		const written = vi.spyOn(store, 'fileWritten').mockImplementation(() => {});
		layoutReady();
		expect(ready).toHaveBeenCalled();
		expect(plugin.registerEvent).toHaveBeenCalledTimes(5);
		const note = new TFile('Main/1-A.md');
		fire('vault:create', note);
		fire('vault:delete', note);
		fire('vault:modify', note);
		expect(written).toHaveBeenCalledWith('Main/1-A.md');
		fire('metadataCache:changed', note);
		fire('vault:rename', note, 'Main/1-Old.md');
		expect(changed.mock.calls).toEqual([['Main/1-A.md'], ['Main/1-A.md'], ['Main/1-A.md']]);

		fire('vault:create', new TFolder('Main'));
		fire('vault:delete', new TFolder('Main'));
		fire('vault:rename', new TFolder('Main'), 'Other');
		expect(changed.mock.calls.slice(3)).toEqual([['Main'], ['Main']]);
		expect(renamed.mock.calls).toEqual([['Main/1-A.md', 'Main/1-Old.md'], ['Main', 'Other']]);
	});

	it.each([
		['lint-note', 'note'],
		['lint-all-notes', 'all'],
	])('%s shows the panel on the %s tab, with no notice, whatever the main notes folder', async (id, tab) => {
		for (const folder of ['Main', '', 'Gone']) {
			Notice.messages = [];
			const { plugin, commands, leaves } = registerSetup();
			plugin.settings.mainNotesFolder = folder;
			commands.get(id)?.();
			await vi.waitFor(() => expect(leaves).toHaveLength(1));
			const view = leaves[0]?.view as { selectTab: ReturnType<typeof vi.fn> };
			await vi.waitFor(() => expect(view.selectTab).toHaveBeenCalledWith(tab));
			expect(Notice.messages).toEqual([]);
		}
	});

	it('toggle-panel opens the panel', async () => {
		const { commands, leaves } = registerSetup();
		commands.get('toggle-panel')?.();
		await vi.waitFor(() => expect(leaves).toHaveLength(1));
	});

	it('opens the panel on the All notes tab from the status bar item', async () => {
		const { leaves } = registerSetup();
		const onSelect = vi.mocked(addStatusBarItem).mock.calls[0]?.[2];
		await onSelect?.();
		expect((leaves[0]?.view as { selectTab: ReturnType<typeof vi.fn> }).selectTab).toHaveBeenCalledWith('all');
	});
});
