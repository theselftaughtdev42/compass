import { debounce, ItemView, Keymap, setTooltip, WorkspaceLeaf } from 'obsidian';
import { LintReport, NoteGroup, NoteRef } from '../lint/report';

export const LINT_VIEW_TYPE = 'compass-lint';
export const LINT_ICON = 'list-checks';

/** The lint panel. It only renders reports it is given and never lints on its own. */
export class LintView extends ItemView {
	private report: LintReport | null = null;
	/** Paths of the notes the panel links to, so unrelated vault changes don't re-render it. */
	private linkedPaths = new Set<string>();

	constructor(
		leaf: WorkspaceLeaf,
		private readonly runLint: () => void,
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
		this.registerEvent(this.app.vault.on('create', (file) => refresh(file.path)));
		this.registerEvent(this.app.vault.on('delete', (file) => refresh(file.path)));
		this.registerEvent(this.app.vault.on('rename', (file, oldPath) => refresh(file.path, oldPath)));
		this.render();
	}

	setReport(report: LintReport): void {
		this.report = report;
		this.render();
	}

	private render(): void {
		const root = this.contentEl;
		root.empty();
		root.addClass('compass-lint');
		this.linkedPaths.clear();

		if (!this.report) {
			root.createDiv({ cls: 'compass-lint-empty', text: 'Not run yet' });
			this.addRunLintButton(root, 'Run lint').addClass('mod-cta');
			return;
		}

		const header = root.createDiv({ cls: 'compass-lint-header' });
		header.createDiv({ cls: 'compass-lint-scope', text: this.report.scopeName });
		header.createDiv({ cls: 'compass-lint-summary', text: this.report.summary });
		if (this.report.scope.kind === 'note') this.addRunLintButton(header, 'Switch to all notes');
		if (this.report.unsortable.length > 0) {
			root.createDiv({ cls: 'compass-lint-section', text: 'Notes without a valid ID' });
			this.renderGroups(this.report.unsortable);
		}
		this.renderGroups(this.report.sorted);
	}

	/** A button that lints all notes. */
	private addRunLintButton(parent: HTMLElement, text: string): HTMLButtonElement {
		const button = parent.createEl('button', { text });
		// Not registerDomEvent: the button goes away on the next render, and its listener with it.
		button.addEventListener('click', () => this.runLint());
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
