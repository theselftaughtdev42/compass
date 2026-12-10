import { debounce, ItemView, Keymap, moment, setIcon, setTooltip, TFile, WorkspaceLeaf } from 'obsidian';
import { LintRun, LintStore } from '../lint/lint-store';
import { LintTabId, panelState } from '../lint/panel-state';
import { ALL_NOTES, basenameOf, buildReport, LintReport, LintScope, NoteGroup, NoteRef, ReportIssue } from '../lint/report';
import { COMPASS_ICON } from '../utils/constants';

export const COMPASS_VIEW_TYPE = 'compass';

const TABS: { id: LintTabId; label: string }[] = [
	{ id: 'note', label: 'This note' },
	{ id: 'all', label: 'All notes' },
];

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
		this.renderTabBar(root);

		const panel = root.createDiv({
			cls: 'compass-lint-panel',
			attr: { role: 'tabpanel', id: panelId(this.selected), 'aria-labelledby': tabButtonId(this.selected) },
		});
		const { view, showStale } = panelState({
			store: this.store,
			autoLint: this.store.autoLint,
			tab: this.selected,
			mainNoteActive: this.mainNoteActive(),
		});
		switch (view.kind) {
			case 'missing-folder': {
				const message = panel.createDiv({ cls: 'compass-lint-empty' });
				setIcon(message.createSpan({ cls: 'compass-lint-warning-icon' }), 'alert-triangle');
				message.appendText(`Main notes folder not found: "${view.folder}"`);
				this.addLintButton(panel, 'Re-run');
				return;
			}
			case 'linting':
				panel.createDiv({ cls: 'compass-lint-empty', text: 'Linting…' });
				return;
			case 'not-run':
				panel.createDiv({ cls: 'compass-lint-empty', text: 'Not run yet' });
				this.addLintButton(panel, 'Run lint');
				return;
		}

		if (showStale) {
			const banner = panel.createDiv({ cls: 'compass-lint-stale' });
			banner.createSpan({ text: 'Results may be out of date' });
			this.addLintButton(banner, 'Re-run');
		}

		if (view.kind === 'no-active-note') {
			this.renderNoNote(panel);
			return;
		}

		const report = this.reportFor(view.run);

		const header = panel.createDiv({ cls: 'compass-lint-header' });
		if (report.scope.kind === 'note') header.createDiv({ cls: 'compass-lint-scope', text: report.scopeName });
		header.createDiv({ cls: 'compass-lint-summary', text: report.summary });
		if (report.elsewhereHint) header.createDiv({ cls: 'compass-lint-hint', text: report.elsewhereHint });
		header.createDiv({ cls: 'compass-lint-ran-at', text: `Last run ${ranAtText(new Date(view.run.ranAt))}` });
		const { unsortable, sorted, idFirstHint } = report;
		// **This note** has one group, named in the header already: list its issues without a group header.
		if (report.scope.kind === 'note') {
			const issues = [...unsortable, ...sorted].flatMap((group) => group.issues);
			if (issues.length > 0) this.renderIssues(panel.createDiv({ cls: 'compass-lint-issues' }), issues);
			return;
		}
		if (unsortable.length > 0) {
			panel.createDiv({ cls: 'compass-lint-section', text: 'Notes without a valid ID' });
			if (idFirstHint) panel.createDiv({ cls: 'compass-lint-hint', text: idFirstHint });
			this.renderGroups(panel, unsortable);
			if (sorted.length > 0) panel.createDiv({ cls: 'compass-lint-section', text: 'Notes with a valid ID' });
		}
		this.renderGroups(panel, sorted);
	}

	/** Whether the active file is a main note from the run. */
	private mainNoteActive(): boolean {
		const path = this.notePath;
		return path !== null && (this.store.run?.notes.some((note) => note.path === path) ?? false);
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
		return file && this.isMainNote(file)
			? `${file.basename} wasn't in the last run`
			: `${basenameOf(path)} isn't a main note`;
	}

	/** A button that lints, keeping the selected tab. */
	private addLintButton(parent: HTMLElement, text: string): void {
		const button = parent.createEl('button', { cls: 'mod-cta', text });
		// Not registerDomEvent: the button goes away on the next render, and its listener with it.
		button.addEventListener('click', () => void this.store.lint());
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
	selectTab(id: LintTabId): void {
		this.selected = id;
		this.render();
		this.contentEl.querySelector<HTMLElement>(`#${tabButtonId(id)}`)?.focus();
	}

	/**
	 * Note groups as native tree items, like the file explorer's folders, so themes style them.
	 * Each starts expanded; collapsing isn't saved, so the next render expands it again.
	 */
	private renderGroups(parent: HTMLElement, groups: NoteGroup[]): void {
		for (const group of groups) {
			const groupEl = parent.createDiv({ cls: 'tree-item compass-lint-group' });
			const self = groupEl.createDiv({
				cls: 'tree-item-self is-clickable mod-collapsible compass-lint-note',
				attr: { role: 'button', tabindex: '0', 'aria-expanded': 'true' },
			});
			const chevron = self.createDiv({ cls: 'tree-item-icon collapse-icon' });
			setIcon(chevron, 'right-triangle');
			this.addNoteLink(self.createDiv({ cls: 'tree-item-inner' }), group);
			addFlair(self, String(group.issues.length));
			const children = groupEl.createDiv({ cls: 'tree-item-children' });
			this.renderIssues(children, group.issues);

			const toggle = () => {
				const collapsed = !groupEl.hasClass('is-collapsed');
				groupEl.toggleClass('is-collapsed', collapsed);
				chevron.toggleClass('is-collapsed', collapsed);
				children.toggle(!collapsed);
				self.setAttr('aria-expanded', String(!collapsed));
			};
			// Not registerDomEvent: the row goes away on the next render, and its listeners with it.
			self.addEventListener('click', (evt) => {
				// The note link opens the note rather than collapsing its group.
				if ((evt.target as HTMLElement).closest('a')) return;
				toggle();
			});
			self.addEventListener('keydown', (evt) => {
				if (evt.target !== self || (evt.key !== 'Enter' && evt.key !== ' ')) return;
				evt.preventDefault();
				toggle();
			});
		}
	}

	/** One tree item row per lint issue: its name, its muted detail, and its rule badge in the flair slot. */
	private renderIssues(parent: HTMLElement, issues: ReportIssue[]): void {
		for (const issue of issues) {
			const row = parent.createDiv({ cls: 'tree-item compass-lint-issue' }).createDiv({ cls: 'tree-item-self' });
			const text = row.createDiv({ cls: 'tree-item-inner compass-lint-text' });
			text.createSpan({ cls: 'compass-lint-name', text: issue.name });
			text.appendText(' ');
			const detail = text.createSpan({ cls: 'compass-lint-detail' });
			for (const part of issue.detailParts) {
				if (typeof part === 'string') detail.appendText(part);
				else this.addNoteLink(detail, part);
			}
			setTooltip(addFlair(row, issue.rule, 'compass-lint-rule'), issue.ruleSummary);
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

/** Text in a tree item's flair slot, at the right of its row. Returns the flair. */
function addFlair(self: HTMLElement, text: string, cls?: string): HTMLElement {
	const flair = self.createDiv({ cls: 'tree-item-flair-outer' }).createSpan({ cls: 'tree-item-flair', text });
	if (cls) flair.addClass(cls);
	return flair;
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
