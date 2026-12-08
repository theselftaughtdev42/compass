import { Notice, TFile } from 'obsidian';
import type CompassPlugin from '../main';
import { ALL_NOTES, buildReport, LintScope } from '../lint/report';
import { collectMainNotes, isInMainNotesFolder } from '../lint/vault-notes';
import { lintNotes } from '../rules/lint';
import { LINT_ICON, LINT_VIEW_TYPE, LintView } from '../ui/lint-view';

export function registerLint(plugin: CompassPlugin): void {
	plugin.registerView(
		LINT_VIEW_TYPE,
		(leaf) =>
			new LintView(leaf, {
				lint: (scope) => void lint(plugin, scope),
				relint: (view, scope) => void lint(plugin, scope, view),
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

/** Lints the main notes folder, shows the report in the lint panel and a count notice. */
export function lintAllNotes(plugin: CompassPlugin): Promise<void> {
	return lint(plugin, ALL_NOTES);
}

/** Lints the main notes folder, showing only the active main note's lint issues. */
export async function lintActiveNote(plugin: CompassPlugin): Promise<void> {
	const file = plugin.app.workspace.getActiveFile();
	if (!file || !isMainNote(plugin, file)) {
		new Notice('The active file isn\'t a main note');
		return;
	}
	await lint(plugin, { kind: 'note', path: file.path });
}

function isMainNote(plugin: CompassPlugin, file: TFile): boolean {
	return file.extension === 'md' && isInMainNotesFolder(file, plugin.settings.mainNotesFolder);
}

/** Counts lint runs, so a run that finishes after a newer one has started is dropped. */
let latestRun = 0;

/**
 * Lints with `scope` and shows the report in the lint panel with a count notice. An auto re-run
 * passes its `panel` instead: the report goes there without a notice or revealing the panel.
 * The result is dropped if a newer run has started or the panel has closed.
 */
async function lint(plugin: CompassPlugin, scope: LintScope, panel?: LintView): Promise<void> {
	const run = ++latestRun;
	const superseded = () => run !== latestRun || panel?.closed === true;
	const folder = plugin.settings.mainNotesFolder;
	const notes = await collectMainNotes(plugin.app, folder);
	if (superseded()) return;
	if (!notes) {
		if (panel) panel.markStale();
		else new Notice(`Main notes folder not found: "${folder}"`);
		return;
	}
	const view = panel ?? (await openLintPanel(plugin));
	if (!view || superseded()) return;
	// A re-run of a note deleted, moved or left out by a folder change would report no issues.
	if (scope.kind === 'note' && !notes.some((note) => note.path === scope.path)) {
		view.showScopeNotMainNote();
		return;
	}
	const issues = lintNotes(notes, { allowIdInHeading: plugin.settings.allowIdInHeading });
	const report = buildReport(notes, issues, scope);
	if (!panel) new Notice(report.notice);
	view.setReport(report, folder);
}

/** Flags lint panel results as out of date if they were linted against another main notes folder. */
export function mainNotesFolderChanged(plugin: CompassPlugin): void {
	for (const leaf of plugin.app.workspace.getLeavesOfType(LINT_VIEW_TYPE)) {
		if (leaf.view instanceof LintView) leaf.view.mainNotesFolderChanged(plugin.settings.mainNotesFolder);
	}
}

/** Flags lint panel results as out of date, since a setting changed what lint accepts. */
export function lintOptionsChanged(plugin: CompassPlugin): void {
	for (const leaf of plugin.app.workspace.getLeavesOfType(LINT_VIEW_TYPE)) {
		if (leaf.view instanceof LintView) leaf.view.lintOptionsChanged();
	}
}

/** Re-lints a lint panel with out-of-date results once auto re-run is on, or stops a pending re-run once it is off. */
export function autoRerunLintChanged(plugin: CompassPlugin): void {
	for (const leaf of plugin.app.workspace.getLeavesOfType(LINT_VIEW_TYPE)) {
		if (leaf.view instanceof LintView) leaf.view.autoRerunChanged();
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
