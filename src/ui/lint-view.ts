import { debounce, ItemView, Keymap, moment, setTooltip, TAbstractFile, TFile, WorkspaceLeaf } from 'obsidian';
import { ALL_NOTES, basenameOf, LintReport, LintScope, NoteGroup, NoteRef } from '../lint/report';
import { isMainNotePath } from '../utils/folder-path';

export const LINT_VIEW_TYPE = 'compass-lint';
export const LINT_ICON = 'list-checks';

/**
 * The lint panel. It only renders reports it is given and never lints on its own,
 * but flags its report as out of date once a main note or the main notes folder changes.
 */
export class LintView extends ItemView {
	private report: LintReport | null = null;
	/** The main notes folder the report was linted against. */
	private lintedFolder = '';
	private ranAt = new Date();
	/** The report's scope, following the scoped note if it is renamed. */
	private lintScope: LintScope = ALL_NOTES;
	private stale = false;
	/** Set when a re-run found the scoped note is no longer a main note. */
	private scopeNotMainNote = false;
	/** Paths of the notes the panel links to, so unrelated vault changes don't re-render it. */
	private linkedPaths = new Set<string>();

	constructor(
		leaf: WorkspaceLeaf,
		private readonly runLint: (scope: LintScope) => void,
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
				if (this.lintScope.kind === 'note' && this.lintScope.path === oldPath) {
					this.lintScope = { kind: 'note', path: file.path };
				}
				this.checkStale(file, file.path, oldPath);
				refresh(file.path, oldPath);
			}),
		);
		// Not vault `modify`: by `changed` the frontmatter the lint reads is already re-parsed.
		this.registerEvent(this.app.metadataCache.on('changed', (file) => this.checkStale(file, file.path)));
		this.render();
	}

	setReport(report: LintReport, mainNotesFolder: string): void {
		this.report = report;
		this.lintedFolder = mainNotesFolder;
		this.ranAt = new Date();
		this.lintScope = report.scope;
		this.stale = false;
		this.scopeNotMainNote = false;
		this.render();
	}

	/** Shows, in place of Re-run, that the scoped note can't be linted on its own any more. */
	showScopeNotMainNote(): void {
		this.scopeNotMainNote = true;
		this.render();
	}

	/**
	 * Flags the report as out of date if the main notes folder is no longer the one it was linted
	 * against, or if the scoped note may be a main note again.
	 */
	mainNotesFolderChanged(mainNotesFolder: string): void {
		if (mainNotesFolder !== this.lintedFolder || this.scopeNotMainNote) this.markStale();
	}

	/**
	 * Flags the report as out of date if `file`, at any of `paths`, is a main note, or is the
	 * scoped note that was no longer a main note and may be one again.
	 */
	private checkStale(file: TAbstractFile, ...paths: string[]): void {
		if (!(file instanceof TFile)) return;
		const scopedNote = this.scopeNotMainNote && this.lintScope.kind === 'note' ? this.lintScope.path : null;
		if (paths.some((path) => path === scopedNote || isMainNotePath(path, this.lintedFolder))) {
			this.markStale();
		}
	}

	/** Shows the "may be out of date" banner with Re-run, in place of any "no longer a main note" one. */
	private markStale(): void {
		if (!this.report || (this.stale && !this.scopeNotMainNote)) return;
		this.stale = true;
		this.scopeNotMainNote = false;
		this.render();
	}

	private render(): void {
		const root = this.contentEl;
		root.empty();
		root.addClass('compass-lint');
		this.linkedPaths.clear();

		if (!this.report) {
			root.createDiv({ cls: 'compass-lint-empty', text: 'Not run yet' });
			this.addRunLintButton(root, 'Run lint', () => ALL_NOTES).addClass('mod-cta');
			return;
		}

		if (this.stale) {
			const banner = root.createDiv({ cls: 'compass-lint-stale' });
			if (this.scopeNotMainNote && this.lintScope.kind === 'note') {
				banner.createSpan({ text: `${basenameOf(this.lintScope.path)} is no longer a main note` });
				this.addRunLintButton(banner, 'Switch to all notes', () => ALL_NOTES).addClass('mod-cta');
			} else {
				banner.createSpan({ text: 'Results may be out of date' });
				this.addRunLintButton(banner, 'Re-run', () => this.lintScope).addClass('mod-cta');
			}
		}

		const header = root.createDiv({ cls: 'compass-lint-header' });
		header.createDiv({ cls: 'compass-lint-scope', text: this.report.scopeName });
		header.createDiv({ cls: 'compass-lint-summary', text: this.report.summary });
		header.createDiv({ cls: 'compass-lint-ran-at', text: `Last run ${ranAtText(this.ranAt)}` });
		if (this.report.scope.kind === 'note') {
			this.addRunLintButton(header, 'Switch to all notes', () => ALL_NOTES);
		}
		if (this.report.unsortable.length > 0) {
			root.createDiv({ cls: 'compass-lint-section', text: 'Notes without a valid ID' });
			this.renderGroups(this.report.unsortable);
		}
		this.renderGroups(this.report.sorted);
	}

	/** A button that lints with the scope `scope` returns when it is selected. */
	private addRunLintButton(parent: HTMLElement, text: string, scope: () => LintScope): HTMLButtonElement {
		const button = parent.createEl('button', { text });
		// Not registerDomEvent: the button goes away on the next render, and its listener with it.
		button.addEventListener('click', () => this.runLint(scope()));
		return button;
	}

	private renderGroups(groups: NoteGroup[]): void {
		for (const group of groups) {
			const groupEl = this.contentEl.createDiv({ cls: 'compass-lint-group' });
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

/** The time of day for a run today, else the date and time. */
function ranAtText(ranAt: Date): string {
	const time = moment(ranAt);
	return time.format(time.isSame(moment(), 'day') ? 'LT' : 'lll');
}
