import { Notice } from 'obsidian';
import type CompassPlugin from '../main';
import { ALL_NOTES, buildReport, LintScope } from '../lint/report';
import { collectMainNotes, isInMainNotesFolder } from '../lint/vault-notes';
import { lintNotes } from '../rules/lint';
import { LINT_ICON, LINT_VIEW_TYPE, LintView } from '../ui/lint-view';

export function registerLint(plugin: CompassPlugin): void {
	plugin.registerView(LINT_VIEW_TYPE, (leaf) => new LintView(leaf, (scope) => void lint(plugin, scope)));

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
	if (!file || file.extension !== 'md' || !isInMainNotesFolder(file, plugin.settings.mainNotesFolder)) {
		new Notice('The active file isn\'t a main note');
		return;
	}
	await lint(plugin, { kind: 'note', path: file.path });
}

async function lint(plugin: CompassPlugin, scope: LintScope): Promise<void> {
	const folder = plugin.settings.mainNotesFolder;
	const notes = await collectMainNotes(plugin.app, folder);
	if (!notes) {
		new Notice(`Main notes folder not found: "${folder}"`);
		return;
	}
	// A re-run of a note deleted, moved or left out by a folder change would report no issues.
	if (scope.kind === 'note' && !notes.some((note) => note.path === scope.path)) {
		(await openLintPanel(plugin))?.showScopeNotMainNote();
		return;
	}
	const report = buildReport(notes, lintNotes(notes), scope);
	new Notice(report.notice);
	(await openLintPanel(plugin))?.setReport(report, folder);
}

/** Flags lint panel results as out of date if they were linted against another main notes folder. */
export function mainNotesFolderChanged(plugin: CompassPlugin): void {
	for (const leaf of plugin.app.workspace.getLeavesOfType(LINT_VIEW_TYPE)) {
		if (leaf.view instanceof LintView) leaf.view.mainNotesFolderChanged(plugin.settings.mainNotesFolder);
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
