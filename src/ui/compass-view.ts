import { debounce, getLanguage, ItemView, Keymap, setIcon, TFile, WorkspaceLeaf } from 'obsidian';
import { LintRun, LintStore } from '../lint/lint-store';
import { LintTabId, panelState } from '../lint/panel-state';
import { missingFolderMessage } from '../lint/vault-notes';
import { ALL_NOTES, basenameOf, buildReport, LintReport, LintScope, NoteRef } from '../lint/report';
import { renderGroups, renderIssues } from './lint-tree';
import { panelId, renderEmptyState, renderToolbar, tabButtonId } from './panel-chrome';
import { COMPASS_ICON } from '../utils/constants';

export const COMPASS_VIEW_TYPE = 'compass';

/**
 * The Compass panel, a view of the lint store's run. Its **All notes** and **This note** tabs show the
 * same run: every main note's issues, and the active main note's. **This note** follows the active
 * main note from the run's results, without linting.
 */
export class CompassView extends ItemView {
	/** The active file, which **This note** shows, following renames. Null without one. */
	private notePath: string | null = null;
	private selected: LintTabId = 'all';
	/** The run {@link reports} were built from. */
	private reportsRun: LintRun | null = null;
	/** Reports built from the run, by scope: `all`, or the note's path. */
	private readonly reports = new Map<string, LintReport>();
	/** Paths of the notes the panel links to, so unrelated vault changes don't re-render it. */
	private linkedPaths = new Set<string>();

	constructor(
		leaf: WorkspaceLeaf,
		private readonly store: LintStore,
		private readonly isMainNote: (file: TFile) => boolean,
	) {
		super(leaf);
	}

	getViewType(): string {
		return COMPASS_VIEW_TYPE;
	}

	getDisplayText(): string {
		return 'Compass';
	}

	getIcon(): string {
		return COMPASS_ICON;
	}

	async onOpen(): Promise<void> {
		this.notePath = this.app.workspace.getActiveFile()?.path ?? null;
		this.register(this.store.onChange(() => this.render()));
		// Grey out, or bring back, entries for notes deleted, renamed or restored since the run.
		const render = debounce(() => this.render(), 200, true);
		const refresh = (...paths: string[]) => {
			if (paths.some((path) => this.linkedPaths.has(path))) render();
		};
		this.registerEvent(this.app.vault.on('create', (file) => refresh(file.path)));
		this.registerEvent(this.app.vault.on('delete', (file) => refresh(file.path)));
		this.registerEvent(
			this.app.vault.on('rename', (file, oldPath) => {
				const followed = this.notePath === oldPath;
				if (followed) this.notePath = file.path;
				// **This note** shows the note's name, which isn't always a linked path.
				if (followed && this.selected === 'note') render();
				else refresh(file.path, oldPath);
			}),
		);
		this.registerEvent(
			this.app.workspace.on('file-open', (file) => {
				const path = file?.path ?? null;
				if (path === this.notePath) return;
				this.notePath = path;
				if (this.selected === 'note') this.render();
			}),
		);
		this.render();
	}

	/** The report the selected tab shows from `run`. The panel state has already checked that **This note** has a main note from the run. */
	private reportFor(run: LintRun): LintReport {
		if (run !== this.reportsRun) {
			this.reports.clear();
			this.reportsRun = run;
		}
		const path = this.selected === 'note' ? this.notePath : null;
		const scope: LintScope = path ? { kind: 'note', path } : ALL_NOTES;
		const key = path ?? 'all';
		let report = this.reports.get(key);
		if (!report) {
			report = buildReport(run.notes, run.issues, scope);
			this.reports.set(key, report);
		}
		return report;
	}

	private render(): void {
		const root = this.contentEl;
		root.empty();
		root.addClass('compass-lint');
		this.linkedPaths.clear();
		const { view, showStale, showRerun } = panelState({
			store: this.store,
			autoLint: this.store.autoLint,
			tab: this.selected,
			mainNoteActive: this.mainNoteActive(),
		});
		const lint = () => void this.store.lint();
		renderToolbar(root, {
			selected: this.selected,
			onSelect: (id) => this.selectTab(id),
			rerun: showRerun ? { showStaleDot: showStale, onClick: lint } : undefined,
		});

		const panel = root.createDiv({
			cls: 'compass-lint-panel',
			attr: { role: 'tabpanel', id: panelId(this.selected), 'aria-labelledby': tabButtonId(this.selected) },
		});
		switch (view.kind) {
			case 'no-folder':
				renderEmptyState(panel, {
					icon: 'folder-cog',
					text: 'Set your main notes folder in Settings → Compass to start linting.',
				});
				return;
			case 'missing-folder':
				renderEmptyState(panel, {
					icon: 'alert-triangle',
					text: missingFolderMessage(view.folder),
					button: { text: 'Try again', onClick: lint },
				});
				return;
			case 'linting':
				renderEmptyState(panel, { icon: 'loader', text: 'Linting…' });
				return;
			case 'not-run':
				renderEmptyState(panel, { icon: 'play', text: 'Not run yet', button: { text: 'Run lint', onClick: lint } });
				return;
		}

		if (showStale) {
			const notice = panel.createDiv({ cls: 'compass-lint-stale', attr: { role: 'status' } });
			setIcon(notice.createSpan({ cls: 'compass-lint-stale-icon' }), 'history');
			notice.createSpan({ cls: 'compass-lint-stale-text', text: 'Results may be out of date' });
		}

		if (view.kind === 'no-active-note') {
			renderEmptyState(panel, { icon: 'file-question', text: this.noNoteText() });
			return;
		}

		const report = this.reportFor(view.run);
		const { scope } = report;
		const clean = report.issues.length === 0;

		const header = panel.createDiv({ cls: 'compass-lint-header' });
		if (scope.kind === 'note') {
			header.createDiv({ cls: 'compass-lint-scope', text: report.scopeName });
		}
		if (!clean) header.createDiv({ cls: 'compass-lint-summary', text: report.summary });
		const meta = header.createDiv({ cls: 'compass-lint-meta' });
		if (report.elsewhereHint) meta.createDiv({ text: report.elsewhereHint });
		meta.createDiv({ text: `Last run ${ranAtText(new Date(view.run.ranAt))}` });

		if (clean) {
			renderEmptyState(panel, { icon: 'circle-check', text: report.summary });
			return;
		}

		const addNoteLink = (parent: HTMLElement, note: NoteRef) => this.addNoteLink(parent, note);
		// **This note** has one group, named in the header already: list its issues without a group header.
		if (scope.kind === 'note') {
			renderIssues(panel.createDiv({ cls: 'compass-lint-issues' }), report.issues, addNoteLink);
			return;
		}
		const { unsortable, sorted, subfolder, idFirstHint } = report;
		// Sections get a header only when there is more than one of them.
		const headed = [unsortable, sorted, subfolder].filter((groups) => groups.length > 0).length > 1;
		if (unsortable.length > 0) {
			panel.createDiv({ cls: 'compass-lint-section', text: 'Notes without a valid ID' });
			if (idFirstHint) panel.createDiv({ cls: 'compass-lint-hint', text: idFirstHint });
			renderGroups(panel, unsortable, addNoteLink);
		}
		if (headed && sorted.length > 0) panel.createDiv({ cls: 'compass-lint-section', text: 'Notes with a valid ID' });
		renderGroups(panel, sorted, addNoteLink);
		if (subfolder.length > 0) {
			if (headed) panel.createDiv({ cls: 'compass-lint-section', text: 'Notes in a subfolder' });
			renderGroups(panel, subfolder, addNoteLink);
		}
	}

	/** Whether the active file is a main note from the run. */
	private mainNoteActive(): boolean {
		const path = this.notePath;
		return path !== null && (this.store.run?.notes.some((note) => note.path === path) ?? false);
	}

	/** Why **This note** has no report from the run: no active file, or one the run didn't lint. */
	private noNoteText(): string {
		const path = this.notePath;
		if (!path) return 'No active note';
		const file = this.app.vault.getFileByPath(path);
		return file && this.isMainNote(file)
			? `"${file.basename}" wasn't in the last run`
			: `"${basenameOf(path)}" isn't a main note`;
	}

	/** Selects a tab, which never lints, keeping focus on it across the re-render. */
	selectTab(id: LintTabId): void {
		this.selected = id;
		this.render();
		this.contentEl.querySelector<HTMLElement>(`#${tabButtonId(id)}`)?.focus();
	}

	/** The note's name, which opens it; greyed out and inert if the note no longer exists. */
	private addNoteLink(parent: HTMLElement, note: NoteRef): void {
		this.linkedPaths.add(note.path);
		if (!this.app.vault.getFileByPath(note.path)) {
			parent.createSpan({ cls: 'compass-lint-missing', text: note.name });
			return;
		}
		const link = parent.createEl('a', { cls: 'internal-link', text: note.name });
		// Not registerDomEvent: the link goes away on the next render, and its listener with it.
		link.addEventListener('click', (evt) => {
			evt.preventDefault();
			// Deleted within the refresh debounce: do nothing until the panel re-renders.
			const file = this.app.vault.getFileByPath(note.path);
			if (file) void this.app.workspace.getLeaf(Keymap.isModEvent(evt)).openFile(file);
		});
	}
}

/** The time of day for a run today, else the date and time. */
function ranAtText(ranAt: Date): string {
	// Intl, not Obsidian's `moment`: plugin review can't resolve moment's types, so it reads as `any`.
	const time = ranAt.toLocaleTimeString(getLanguage(), { timeStyle: 'medium' });
	if (ranAt.toDateString() === new Date().toDateString()) return time;
	return `${ranAt.toLocaleDateString(getLanguage(), { dateStyle: 'medium' })} ${time}`;
}
