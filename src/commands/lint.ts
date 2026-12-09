import { TFile } from 'obsidian';
import type CompassPlugin from '../main';
import { collectMainNotes, isInMainNotesFolder } from '../lint/vault-notes';
import { lintNotes } from '../rules/lint';
import { lintOptionsFrom } from '../settings-defaults';
import { LINT_ICON, LINT_VIEW_TYPE, LintTabId, LintView } from '../ui/lint-view';

export function registerLint(plugin: CompassPlugin): void {
	plugin.registerView(
		LINT_VIEW_TYPE,
		(leaf) =>
			new LintView(leaf, {
				lint: (select) => void lint(plugin, { select }),
				relint: (panel) => void lint(plugin, { panel }),
				autoRerun: () => plugin.settings.autoRerunLint,
				isMainNote: (file) => isMainNote(plugin, file),
			}),
	);

	plugin.addCommand({
		id: 'lint-note',
		name: 'Lint note',
		callback: () => void lintActiveNote(plugin),
	});
	plugin.addCommand({
		id: 'lint-all-notes',
		name: 'Lint all notes',
		callback: () => void lintAllNotes(plugin),
	});
	plugin.addCommand({
		id: 'open-lint-panel',
		name: 'Open lint panel',
		callback: () => void openLintPanel(plugin),
	});
	plugin.addRibbonIcon(LINT_ICON, 'Open lint panel', () => void openLintPanel(plugin));
}

/** Lints the main notes folder, showing the run in the lint panel on **All notes**. */
export function lintAllNotes(plugin: CompassPlugin): Promise<void> {
	return lint(plugin, { select: 'all' });
}

/** Lints the main notes folder, showing the run in the lint panel on **This note** for the active file. */
export function lintActiveNote(plugin: CompassPlugin): Promise<void> {
	return lint(plugin, { select: 'note' });
}

function isMainNote(plugin: CompassPlugin, file: TFile): boolean {
	return file.extension === 'md' && isInMainNotesFolder(file, plugin.settings.mainNotesFolder);
}

/** Counts lint runs, so a run that finishes after a newer one has started is dropped. */
let latestRun = 0;

/** Where a lint run goes: the tab a command selects, or the panel an auto re-run is for. */
type LintTarget = { select: LintTabId } | { panel: LintView };

/**
 * Lints the main notes folder and shows the run in both lint panel tabs. A command reveals the
 * panel and selects its tab. An auto re-run passes its panel instead: the run goes there without
 * revealing the panel or changing tab. A missing main notes folder shows in the panel. The result is dropped if a newer run has started or the panel has closed.
 */
async function lint(plugin: CompassPlugin, target: LintTarget): Promise<void> {
	const run = ++latestRun;
	const panel = 'panel' in target ? target.panel : null;
	const superseded = () => run !== latestRun || panel?.closed === true;
	const folder = plugin.settings.mainNotesFolder;
	const startedAt = Date.now();
	const notes = await collectMainNotes(plugin.app, folder);
	if (superseded()) return;
	const view = panel ?? (await openLintPanel(plugin));
	if (superseded()) return;
	if (!notes) {
		view?.setFolderMissing(folder);
		return;
	}
	if (!view) return;
	const issues = lintNotes(notes, lintOptionsFrom(plugin.settings));
	const lintRun = { notes, issues, mainNotesFolder: folder, startedAt };
	view.setRun(lintRun, 'select' in target ? target.select : null);
}

/** Re-lints each open lint panel that has run, after a setting changed. */
export function settingsChanged(plugin: CompassPlugin): void {
	for (const leaf of plugin.app.workspace.getLeavesOfType(LINT_VIEW_TYPE)) {
		if (leaf.view instanceof LintView) leaf.view.settingsChanged();
	}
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
