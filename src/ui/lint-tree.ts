import { setIcon, setTooltip } from 'obsidian';
import { NoteGroup, ReportIssue } from '../lint/report';
import type { NoteRef } from '../utils/folder-path';

/** Adds a note's name, which opens it, to `parent`. */
export type AddNoteLink = (parent: HTMLElement, note: NoteRef) => void;

/**
 * Note groups as native tree items, like the file explorer's folders, so themes style them.
 * Each starts expanded; collapsing isn't saved, so the next render expands it again.
 */
export function renderGroups(parent: HTMLElement, groups: NoteGroup[], addNoteLink: AddNoteLink): void {
	for (const group of groups) {
		const { item, row } = createTreeItem(parent, 'compass-lint-group', 'is-clickable mod-collapsible compass-lint-note');
		row.setAttrs({ role: 'button', tabindex: '0', 'aria-expanded': 'true' });
		const chevron = row.createDiv({ cls: 'tree-item-icon collapse-icon' });
		setIcon(chevron, 'right-triangle');
		addNoteLink(row.createDiv({ cls: 'tree-item-inner' }), group);
		addFlair(row, String(group.issues.length));
		const children = item.createDiv({ cls: 'tree-item-children' });
		renderIssues(children, group.issues, addNoteLink);

		const toggle = () => {
			const collapsed = !item.hasClass('is-collapsed');
			item.toggleClass('is-collapsed', collapsed);
			chevron.toggleClass('is-collapsed', collapsed);
			children.toggle(!collapsed);
			row.setAttr('aria-expanded', String(!collapsed));
		};
		// Not registerDomEvent: the row goes away on the next render, and its listeners with it.
		row.addEventListener('click', (evt) => {
			// The note link opens the note rather than collapsing its group.
			if ((evt.target as HTMLElement).closest('a')) return;
			toggle();
		});
		row.addEventListener('keydown', (evt) => {
			if (evt.target !== row || (evt.key !== 'Enter' && evt.key !== ' ')) return;
			evt.preventDefault();
			toggle();
		});
	}
}

/** One tree item row per lint issue: its name, its muted detail, and its rule badge in the flair slot. */
export function renderIssues(parent: HTMLElement, issues: ReportIssue[], addNoteLink: AddNoteLink): void {
	for (const issue of issues) {
		const { row } = createTreeItem(parent, 'compass-lint-issue');
		const text = row.createDiv({ cls: 'tree-item-inner compass-lint-text' });
		text.createSpan({ cls: 'compass-lint-name', text: issue.name });
		text.appendText(' ');
		const detail = text.createSpan({ cls: 'compass-lint-detail' });
		for (const part of issue.detailParts) {
			if (typeof part === 'string') detail.appendText(part);
			else addNoteLink(detail, part);
		}
		setTooltip(addFlair(row, issue.rule, 'compass-lint-rule'), issue.ruleSummary);
	}
}

/** A tree item and its row, the `tree-item-self` that holds its icon, text and flair. */
function createTreeItem(parent: HTMLElement, cls: string, rowCls = ''): { item: HTMLDivElement; row: HTMLDivElement } {
	const item = parent.createDiv({ cls: `tree-item ${cls}` });
	const row = item.createDiv({ cls: `tree-item-self ${rowCls}`.trim() });
	return { item, row };
}

/** Text in a tree item's flair slot, at the right of its row. Returns the flair. */
function addFlair(row: HTMLElement, text: string, cls?: string): HTMLElement {
	const flair = row.createDiv({ cls: 'tree-item-flair-outer' }).createSpan({ cls: 'tree-item-flair', text });
	if (cls) flair.addClass(cls);
	return flair;
}
