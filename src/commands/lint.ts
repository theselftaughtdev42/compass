import { Notice, Platform, TAbstractFile, TFile } from 'obsidian';
import type CompassPlugin from '../main';
import { LintStore } from '../lint/lint-store';
import { LintTabId } from '../lint/panel-state';
import { collectMainNotes, mainNotesFolderProblem } from '../lint/vault-notes';
import { lintOptionsFrom } from '../settings-defaults';
import { COMPASS_VIEW_TYPE, CompassView } from '../ui/compass-view';
import { addStatusBarItem } from '../ui/status-bar';
import { COMPASS_ICON } from '../utils/constants';
import { noteKind } from '../utils/folder-path';
import { isLeafShowing } from './leaf-showing';

/** Sets up the lint store, the Compass panel and the lint commands. Returns the store. */
export function registerLint(plugin: CompassPlugin): LintStore {
	const { app } = plugin;
	const store = new LintStore({
		collect: (folders) => collectMainNotes(app, folders),
		settings: () => ({
			mainNotesFolder: plugin.settings.mainNotesFolder,
			sleepingFolder: plugin.settings.sleepingFolder,
			autoLint: plugin.settings.autoLint,
			options: lintOptionsFrom(plugin.settings),
		}),
	});
	plugin.register(() => store.dispose());
	// Not during onload: wait for the layout, so startup stays light and skips the `create` event
	// Obsidian fires for every file as it loads the vault.
	app.workspace.onLayoutReady(() => {
		watchMainNotes(plugin, store);
		store.layoutReady();
	});

	plugin.registerView(COMPASS_VIEW_TYPE, (leaf) => new CompassView(leaf, store, (file) => isMainNote(plugin, file)));

	plugin.addCommand({
		id: 'lint-note',
		name: 'Lint note',
		callback: () => void lintAndShow(plugin, store, 'note'),
	});
	plugin.addCommand({
		id: 'lint-all-notes',
		name: 'Lint all notes',
		callback: () => void lintAndShow(plugin, store, 'all'),
	});
	plugin.addCommand({
		id: 'toggle-panel',
		name: 'Toggle panel',
		callback: () => void toggleCompassPanel(plugin),
	});
	plugin.addRibbonIcon(COMPASS_ICON, 'Toggle Compass panel', () => void toggleCompassPanel(plugin));
	if (!Platform.isMobile) addStatusBarItem(plugin, store, () => showPanelTab(plugin, 'all'));
	return store;
}

/** Tells the store about every file created, deleted, renamed or re-indexed; it picks out main notes. */
function watchMainNotes(plugin: CompassPlugin, store: LintStore): void {
	const { vault, metadataCache } = plugin.app;
	const changed = (file: TAbstractFile, ...paths: string[]) => {
		if (file instanceof TFile) store.mainNoteChanged(...paths);
	};
	plugin.registerEvent(vault.on('create', (file) => changed(file, file.path)));
	plugin.registerEvent(vault.on('delete', (file) => changed(file, file.path)));
	plugin.registerEvent(vault.on('rename', (file, oldPath) => changed(file, file.path, oldPath)));
	// Not vault `modify`: by `changed` the frontmatter the lint reads is already re-parsed.
	plugin.registerEvent(metadataCache.on('changed', (file) => changed(file, file.path)));
}

/** Lints fresh, then reveals the Compass panel on `tab`; with no usable main notes folder, only says why. */
async function lintAndShow(plugin: CompassPlugin, store: LintStore, tab: LintTabId): Promise<void> {
	const problem = mainNotesFolderProblem(plugin.app, plugin.settings.mainNotesFolder);
	if (problem) {
		new Notice(problem);
		return;
	}
	await store.lint();
	await showPanelTab(plugin, tab);
}

/** Reveals the Compass panel on `tab`, without linting. */
async function showPanelTab(plugin: CompassPlugin, tab: LintTabId): Promise<void> {
	const view = await openCompassPanel(plugin);
	view?.selectTab(tab);
}

function isMainNote(plugin: CompassPlugin, file: TFile): boolean {
	return noteKind(file.path, plugin.settings) === 'main';
}

/** Set while the panel is opening, so a second call reuses it instead of opening another. */
let opening: Promise<CompassView | null> | null = null;

/** Reveals the Compass panel, opening it in the right sidebar if there isn't one. */
export function openCompassPanel(plugin: CompassPlugin): Promise<CompassView | null> {
	opening ??= revealPanel(plugin).finally(() => {
		opening = null;
	});
	return opening;
}

/**
 * Closes the Compass panel if it's showing; otherwise reveals it, opening it if needed.
 * While the panel is opening, a toggle reuses that open rather than closing it.
 */
export function toggleCompassPanel(plugin: CompassPlugin): Promise<CompassView | null> {
	if (opening) return opening;
	const { workspace } = plugin.app;
	const leaf = workspace.getLeavesOfType(COMPASS_VIEW_TYPE)[0];
	if (leaf && isLeafShowing(leaf, [workspace.leftSplit, workspace.rightSplit])) {
		leaf.detach();
		return Promise.resolve(null);
	}
	return openCompassPanel(plugin);
}

async function revealPanel(plugin: CompassPlugin): Promise<CompassView | null> {
	const { workspace } = plugin.app;
	let leaf = workspace.getLeavesOfType(COMPASS_VIEW_TYPE)[0] ?? null;
	if (!leaf) {
		leaf = workspace.getRightLeaf(false);
		if (!leaf) return null;
		await leaf.setViewState({ type: COMPASS_VIEW_TYPE, active: true });
	}
	await workspace.revealLeaf(leaf);
	return leaf.view instanceof CompassView ? leaf.view : null;
}
