import { Platform, setIcon, TAbstractFile, TFile, WorkspaceLeaf, WorkspaceMobileDrawer, WorkspaceSidedock } from 'obsidian';
import type CompassPlugin from '../main';
import { LintStore } from '../lint/lint-store';
import { LintTabId } from '../lint/panel-state';
import { statusBarLabel, statusBarState } from '../lint/status-bar-state';
import { collectMainNotes, isInMainNotesFolder } from '../lint/vault-notes';
import { lintOptionsFrom } from '../settings-defaults';
import { COMPASS_VIEW_TYPE, CompassView } from '../ui/compass-view';
import { COMPASS_ICON } from '../utils/constants';

/** Sets up the lint store, the Compass panel and the lint commands. Returns the store. */
export function registerLint(plugin: CompassPlugin): LintStore {
	const { app } = plugin;
	const store = new LintStore({
		collect: (folder) => collectMainNotes(app, folder),
		settings: () => ({
			mainNotesFolder: plugin.settings.mainNotesFolder,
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
	if (!Platform.isMobile) addStatusBarItem(plugin, store);
	return store;
}

/** Shows the vault's lint issue count in the status bar; selecting it reveals the panel on **All notes**. */
function addStatusBarItem(plugin: CompassPlugin, store: LintStore): void {
	const item = plugin.addStatusBarItem();
	item.addClass('mod-clickable', 'compass-status-bar');
	setIcon(item.createSpan({ cls: 'compass-status-bar-icon' }), COMPASS_ICON);
	const label = item.createSpan();
	const render = () => {
		const state = statusBarState({
			store,
			autoLint: plugin.settings.autoLint,
			showInStatusBar: plugin.settings.showInStatusBar,
		});
		item.toggleClass('compass-hidden', state.kind === 'hidden');
		if (state.kind !== 'hidden') label.setText(statusBarLabel(state));
	};
	plugin.register(store.onChange(render));
	plugin.registerDomEvent(item, 'click', () => {
		void openCompassPanel(plugin).then((view) => view?.selectTab('all'));
	});
	render();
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

/** Lints fresh, then reveals the Compass panel on `tab`. */
async function lintAndShow(plugin: CompassPlugin, store: LintStore, tab: LintTabId): Promise<void> {
	await store.lint();
	const view = await openCompassPanel(plugin);
	view?.selectTab(tab);
}

function isMainNote(plugin: CompassPlugin, file: TFile): boolean {
	return file.extension === 'md' && isInMainNotesFolder(file, plugin.settings.mainNotesFolder);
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
	const leaf = plugin.app.workspace.getLeavesOfType(COMPASS_VIEW_TYPE)[0];
	if (leaf && isShowing(leaf)) {
		leaf.detach();
		return Promise.resolve(null);
	}
	return openCompassPanel(plugin);
}

/** True when `leaf` is the front tab in its group and its sidebar, if any, is expanded. */
function isShowing(leaf: WorkspaceLeaf): boolean {
	const root = leaf.getRoot();
	if ((root instanceof WorkspaceSidedock || root instanceof WorkspaceMobileDrawer) && root.collapsed) return false;
	return leaf.view.containerEl.isShown();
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
