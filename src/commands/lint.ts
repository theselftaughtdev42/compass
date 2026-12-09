import { TAbstractFile, TFile } from 'obsidian';
import type CompassPlugin from '../main';
import { LintStore } from '../lint/lint-store';
import { collectMainNotes, isInMainNotesFolder } from '../lint/vault-notes';
import { lintOptionsFrom } from '../settings-defaults';
import { LINT_ICON, LINT_VIEW_TYPE, LintTabId, LintView } from '../ui/lint-view';

/** Sets up the lint store, the lint panel and the lint commands. Returns the store. */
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

	plugin.registerView(LINT_VIEW_TYPE, (leaf) => new LintView(leaf, store, (file) => isMainNote(plugin, file)));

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
		id: 'open-lint-panel',
		name: 'Open lint panel',
		callback: () => void openLintPanel(plugin),
	});
	plugin.addRibbonIcon(LINT_ICON, 'Open lint panel', () => void openLintPanel(plugin));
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

/** Lints fresh, then reveals the lint panel on `tab`. */
async function lintAndShow(plugin: CompassPlugin, store: LintStore, tab: LintTabId): Promise<void> {
	await store.lint();
	const view = await openLintPanel(plugin);
	view?.selectTab(tab);
}

function isMainNote(plugin: CompassPlugin, file: TFile): boolean {
	return file.extension === 'md' && isInMainNotesFolder(file, plugin.settings.mainNotesFolder);
}

/** Set while the panel is opening, so a second call reuses it instead of opening another. */
let opening: Promise<LintView | null> | null = null;

/** Reveals the lint panel, opening it in the right sidebar if there isn't one. */
export function openLintPanel(plugin: CompassPlugin): Promise<LintView | null> {
	opening ??= revealPanel(plugin).finally(() => {
		opening = null;
	});
	return opening;
}

async function revealPanel(plugin: CompassPlugin): Promise<LintView | null> {
	const { workspace } = plugin.app;
	let leaf = workspace.getLeavesOfType(LINT_VIEW_TYPE)[0] ?? null;
	if (!leaf) {
		leaf = workspace.getRightLeaf(false);
		if (!leaf) return null;
		await leaf.setViewState({ type: LINT_VIEW_TYPE, active: true });
	}
	await workspace.revealLeaf(leaf);
	return leaf.view instanceof LintView ? leaf.view : null;
}
