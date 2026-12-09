import { debounce, ItemView, Keymap, moment, setTooltip, TAbstractFile, TFile, WorkspaceLeaf } from 'obsidian';
import { ALL_NOTES, basenameOf, buildReport, LintReport, LintScope, NoteGroup, NoteRef } from '../lint/report';
import { LintIssue, MainNoteInput } from '../rules/lint';
import { isMainNotePath } from '../utils/folder-path';

export const LINT_VIEW_TYPE = 'compass-lint';
export const LINT_ICON = 'list-checks';

/** How long auto re-run waits after the last main note change. */
const AUTO_RERUN_MS = 1000;

/** A lint panel tab, named after the scope kind it shows. */
export type LintTabId = LintScope['kind'];

const TABS: { id: LintTabId; label: string }[] = [
	{ id: 'note', label: 'This note' },
	{ id: 'all', label: 'All notes' },
];

/** One lint of the whole main notes folder, which both tabs show. */
export interface LintRun {
	notes: MainNoteInput[];
	issues: LintIssue[];
	/** The main notes folder the run linted. */
	mainNotesFolder: string;
	/** When the run started reading notes, in `Date.now()` milliseconds. */
	startedAt: number;
}

/** What the lint panel needs from the plugin. */
export interface LintViewHost {
	/** Lints, showing the run in the panel with `tab` selected. */
	lint(tab: LintTabId): void;
	/** Lints into `view` alone, without selecting a tab. */
	relint(view: LintView): void;
	/** Whether the **Auto re-run lint** setting is on. */
	autoRerun(): boolean;
	isMainNote(file: TFile): boolean;
}

/**
 * The lint panel. Its **All notes** and **This note** tabs show the same lint run: every main
 * note's issues, and the active main note's. Once a main note or the main notes folder changes,
 * it flags the run as out of date, or with auto re-run on, re-lints. **This note** follows the
 * active main note from the run's results, without linting. It never lints before the first run.
 */
export class LintView extends ItemView {
	private run: LintRun | null = null;
	private ranAt = new Date();
	private stale = false;
	/** The main notes folder the last run couldn't find, shown in place of results. Null once a run finds it. */
	private missingFolder: string | null = null;
	/** When a change last made results out of date, so a run in flight when it happened stays out of date. */
	private changedAt = 0;
	/** The active file, which **This note** shows, following renames. Null without one. */
	private notePath: string | null = null;
	private selected: LintTabId = 'all';
	/** Reports built from the run, by scope: `all`, or the note's path. */
	private readonly reports = new Map<string, LintReport>();
	/** Paths of the notes the panel links to, so unrelated vault changes don't re-render it. */
	private linkedPaths = new Set<string>();
	/** Set once the panel closes, so a lint run still in flight doesn't update it. */
	closed = false;
	/** Set while an auto re-run waits out the debounce. */
	private rerunPending = false;
	private readonly rerun = debounce(
		() => {
			this.rerunPending = false;
			this.host.relint(this);
		},
		AUTO_RERUN_MS,
		true,
	);

	constructor(
		leaf: WorkspaceLeaf,
		private readonly host: LintViewHost,
	) {
		super(leaf);
	}

	getViewType(): string {
		return LINT_VIEW_TYPE;
	}

	getDisplayText(): string {
		return 'Lint';
	}

	getIcon(): string {
		return LINT_ICON;
	}

	async onOpen(): Promise<void> {
		this.notePath = this.app.workspace.getActiveFile()?.path ?? null;
		// Grey out, or bring back, entries for notes deleted, renamed or restored since the run.
		const render = debounce(() => this.render(), 200, true);
		const refresh = (...paths: string[]) => {
			if (paths.some((path) => this.linkedPaths.has(path))) render();
		};
		this.registerEvent(
			this.app.vault.on('create', (file) => {
				this.checkStale(file, file.path);
				refresh(file.path);
			}),
		);
		this.registerEvent(
			this.app.vault.on('delete', (file) => {
				this.checkStale(file, file.path);
				refresh(file.path);
			}),
		);
		this.registerEvent(
			this.app.vault.on('rename', (file, oldPath) => {
				const followed = this.notePath === oldPath;
				if (followed) this.notePath = file.path;
				this.checkStale(file, file.path, oldPath);
				// **This note** shows the note's name, which isn't always a linked path.
				if (followed && this.selected === 'note') render();
				else refresh(file.path, oldPath);
			}),
		);
		// Not vault `modify`: by `changed` the frontmatter the lint reads is already re-parsed.
		this.registerEvent(this.app.metadataCache.on('changed', (file) => this.checkStale(file, file.path)));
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

	async onClose(): Promise<void> {
		this.closed = true;
		this.cancelRerun();
	}

	/** Shows `run` in both tabs, selecting `select` if given. */
	setRun(run: LintRun, select: LintTabId | null): void {
		this.cancelRerun();
		this.run = run;
		this.ranAt = new Date();
		this.stale = false;
		this.missingFolder = null;
		this.reports.clear();
		if (select) this.selected = select;
		this.render();
		// A main note changed while the run was in flight, so the run may have missed it.
		if (this.changedAt >= run.startedAt) this.outOfDate();
	}

	/** The report `tab` shows: null for **This note** without a note from the run. */
	reportFor(tab: LintTabId): LintReport | null {
		const run = this.run;
		if (!run) return null;
		let scope: LintScope = ALL_NOTES;
		if (tab === 'note') {
			const path = this.notePath;
			if (!path || !run.notes.some((note) => note.path === path)) return null;
			scope = { kind: 'note', path };
		}
		const key = scope.kind === 'note' ? scope.path : 'all';
		let report = this.reports.get(key);
		if (!report) {
			report = buildReport(run.notes, run.issues, scope);
			this.reports.set(key, report);
		}
		return report;
	}

	/** Shows that a run couldn't find `folder`, the main notes folder, in place of results. */
	setFolderMissing(folder: string): void {
		this.cancelRerun();
		this.missingFolder = folder;
		this.stale = false;
		this.render();
	}

	/**
	 * Flags the run as out of date if it linted another main notes folder, and refreshes whether
	 * **This note**'s file is a main note.
	 */
	mainNotesFolderChanged(mainNotesFolder: string): void {
		const linted = this.missingFolder ?? this.run?.mainNotesFolder;
		if (linted === undefined) return;
		if (mainNotesFolder !== linted) this.outOfDate();
		if (this.selected === 'note') this.render();
	}

	/** Re-lints or flags the run as out of date after a setting changed what lint accepts. */
	lintOptionsChanged(): void {
		this.outOfDate();
	}

	/**
	 * Once auto re-run is on, re-lints a run flagged as out of date. Once it is off, flags the run
	 * as out of date if a re-run was still pending.
	 */
	autoRerunChanged(): void {
		if (this.host.autoRerun()) {
			if (this.stale) this.scheduleRerun();
		} else if (this.cancelRerun()) {
			this.markStale();
		}
	}

	/** Shows the "may be out of date" banner with Re-run. Nothing before the first run. */
	markStale(): void {
		if (!this.run || this.stale) return;
		this.stale = true;
		this.render();
	}

	/** Flags the run as out of date if `file`, at any of `paths`, is a main note. */
	private checkStale(file: TAbstractFile, ...paths: string[]): void {
		if (!(file instanceof TFile) || !this.run) return;
		const folder = this.run.mainNotesFolder;
		if (paths.some((path) => isMainNotePath(path, folder))) this.outOfDate();
	}

	/** Re-lints with auto re-run on, else shows the "may be out of date" banner. Nothing before the first run. */
	private outOfDate(): void {
		this.changedAt = Date.now();
		if (!this.run && this.missingFolder === null) return;
		if (this.host.autoRerun()) this.scheduleRerun();
		else this.markStale();
	}

	private scheduleRerun(): void {
		this.rerunPending = true;
		this.rerun();
	}

	/** Cancels a pending re-run. Returns whether one was pending. */
	private cancelRerun(): boolean {
		const pending = this.rerunPending;
		this.rerun.cancel();
		this.rerunPending = false;
		return pending;
	}

	private render(): void {
		const root = this.contentEl;
		root.empty();
		root.addClass('compass-lint');
		this.linkedPaths.clear();
		this.renderTabBar(root);

		const panel = root.createDiv({
			cls: 'compass-lint-panel',
			attr: { role: 'tabpanel', id: panelId(this.selected), 'aria-labelledby': tabButtonId(this.selected) },
		});
		if (this.missingFolder !== null) {
			panel.createDiv({ cls: 'compass-lint-empty', text: `Main notes folder not found: "${this.missingFolder}"` });
			this.addLintButton(panel, 'Re-run');
			return;
		}
		if (!this.run) {
			panel.createDiv({ cls: 'compass-lint-empty', text: 'Not run yet' });
			this.addLintButton(panel, 'Run lint');
			return;
		}

		if (this.stale) {
			const banner = panel.createDiv({ cls: 'compass-lint-stale' });
			banner.createSpan({ text: 'Results may be out of date' });
			this.addLintButton(banner, 'Re-run');
		}

		const report = this.reportFor(this.selected);
		if (!report) {
			this.renderNoNote(panel);
			return;
		}

		const header = panel.createDiv({ cls: 'compass-lint-header' });
		if (report.scope.kind === 'note') header.createDiv({ cls: 'compass-lint-scope', text: report.scopeName });
		header.createDiv({ cls: 'compass-lint-summary', text: report.summary });
		if (report.elsewhereHint) header.createDiv({ cls: 'compass-lint-hint', text: report.elsewhereHint });
		header.createDiv({ cls: 'compass-lint-ran-at', text: `Last run ${ranAtText(this.ranAt)}` });
		const { unsortable, sorted, idFirstHint } = report;
		if (unsortable.length > 0) {
			panel.createDiv({ cls: 'compass-lint-section', text: 'Notes without a valid ID' });
			if (idFirstHint) panel.createDiv({ cls: 'compass-lint-hint', text: idFirstHint });
			this.renderGroups(panel, unsortable);
			if (sorted.length > 0) panel.createDiv({ cls: 'compass-lint-section', text: 'Notes with a valid ID' });
		}
		this.renderGroups(panel, sorted);
	}

	/** **This note** without a note from the run: none active yet, or one the run didn't lint. */
	private renderNoNote(panel: HTMLElement): void {
		const text = this.noNoteText();
		if (text) {
			panel.createDiv({ cls: 'compass-lint-empty', text });
			return;
		}
		panel.createDiv({ cls: 'compass-lint-scope', text: 'No active note' });
		panel.createDiv({ cls: 'compass-lint-empty', text: 'Open a main note to see its lint issues.' });
	}

	/** Why the active file has no report from the run, or null without an active file. */
	private noNoteText(): string | null {
		const path = this.notePath;
		if (!path) return null;
		const file = this.app.vault.getFileByPath(path);
		return file && this.host.isMainNote(file)
			? `${file.basename} wasn't in the last run`
			: `${basenameOf(path)} isn't a main note`;
	}

	/** A button that lints and keeps the selected tab. */
	private addLintButton(parent: HTMLElement, text: string): void {
		const button = parent.createEl('button', { cls: 'mod-cta', text });
		// Not registerDomEvent: the button goes away on the next render, and its listener with it.
		button.addEventListener('click', () => this.host.lint(this.selected));
	}

	/** The tab bar: buttons in a tablist, with the arrow, Home and End keys moving between them. */
	private renderTabBar(root: HTMLElement): void {
		const bar = root.createDiv({ cls: 'compass-lint-tabs', attr: { role: 'tablist' } });
		TABS.forEach(({ id, label }, index) => {
			const selected = id === this.selected;
			const button = bar.createEl('button', {
				cls: 'compass-lint-tab',
				text: label,
				attr: {
					role: 'tab',
					id: tabButtonId(id),
					'aria-selected': String(selected),
					'aria-controls': panelId(id),
					tabindex: selected ? '0' : '-1',
				},
			});
			button.toggleClass('is-active', selected);
			// Not registerDomEvent: the button goes away on the next render, and its listener with it.
			button.addEventListener('click', () => this.selectTab(id));
			button.addEventListener('keydown', (evt) => {
				const last = TABS.length - 1;
				const target = {
					ArrowLeft: index === 0 ? last : index - 1,
					ArrowRight: index === last ? 0 : index + 1,
					Home: 0,
					End: last,
				}[evt.key];
				const tab = target === undefined ? undefined : TABS[target];
				if (!tab) return;
				evt.preventDefault();
				this.selectTab(tab.id);
			});
		});
	}

	/** Selects a tab, which never lints, keeping focus on it across the re-render. */
	private selectTab(id: LintTabId): void {
		this.selected = id;
		this.render();
		this.contentEl.querySelector<HTMLElement>(`#${tabButtonId(id)}`)?.focus();
	}

	private renderGroups(parent: HTMLElement, groups: NoteGroup[]): void {
		for (const group of groups) {
			const groupEl = parent.createDiv({ cls: 'compass-lint-group' });
			this.addNoteLink(groupEl.createDiv({ cls: 'compass-lint-note' }), group);
			for (const issue of group.issues) {
				const line = groupEl.createDiv({ cls: 'compass-lint-issue' });
				const text = line.createSpan({ cls: 'compass-lint-text', text: `${issue.name}: ` });
				for (const part of issue.detailParts) {
					if (typeof part === 'string') text.appendText(part);
					else this.addNoteLink(text, part);
				}
				const badge = line.createSpan({ cls: 'compass-lint-rule', text: issue.rule });
				setTooltip(badge, issue.ruleSummary);
			}
		}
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

function tabButtonId(id: LintTabId): string {
	return `compass-lint-tab-${id}`;
}

function panelId(id: LintTabId): string {
	return `compass-lint-panel-${id}`;
}

/** The time of day for a run today, else the date and time. */
function ranAtText(ranAt: Date): string {
	const time = moment(ranAt);
	return time.format(time.isSame(moment(), 'day') ? 'LTS' : 'll LTS');
}
