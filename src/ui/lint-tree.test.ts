// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import '../tests/support/dom';
import { press, texts } from '../tests/support/dom';
import type { NoteGroup, ReportIssue } from '../lint/report';
import type { NoteRef } from '../utils/folder-path';
import { AddNoteLink, renderGroups, renderIssues } from './lint-tree';

const ORPHAN: ReportIssue = {
	kind: 'orphan',
	name: 'Orphan',
	detailParts: ['predecessor ', { path: 'Main/3.md', name: '3' }, " doesn't exist"],
	rule: 'N3',
	ruleSummary: "A note's predecessor exists.",
	actions: [],
};

/** Adds each note as a link named for it. */
const addNoteLink: AddNoteLink = (parent: HTMLElement, note: NoteRef) => {
	parent.createEl('a', { text: note.name, attr: { 'data-path': note.path } });
};

describe('renderIssues', () => {
	it('shows each issue with its name, its detail with linked notes, and its rule badge', () => {
		const root = document.createElement('div');
		renderIssues(root, [ORPHAN], addNoteLink);
		expect(texts(root, '.compass-lint-name')).toEqual(['Orphan']);
		expect(texts(root, '.compass-lint-detail')).toEqual(["predecessor 3 doesn't exist"]);
		expect(root.querySelector('.compass-lint-detail a')?.getAttribute('data-path')).toBe('Main/3.md');
		const badge = root.querySelector<HTMLElement>('.compass-lint-rule')!;
		expect(badge.textContent).toBe('N3');
		expect(badge.dataset.tooltip).toBe("A note's predecessor exists.");
	});
});

describe('renderGroups', () => {
	const groups: NoteGroup[] = [
		{ path: 'Main/3a-A.md', name: '3a-A', issues: [ORPHAN, ORPHAN] },
		{ path: 'Main/4-B.md', name: '4-B', issues: [ORPHAN] },
	];

	function setup() {
		const root = document.createElement('div');
		const link = vi.fn(addNoteLink);
		renderGroups(root, groups, link);
		const group = root.querySelector<HTMLElement>('.compass-lint-group')!;
		const row = group.querySelector<HTMLElement>('.tree-item-self')!;
		const children = group.querySelector<HTMLElement>('.tree-item-children')!;
		const collapsed = () => group.classList.contains('is-collapsed');
		return { root, link, group, row, children, collapsed };
	}

	it('shows one expanded group per note, with its link, issue count and issues', () => {
		const { root, link, row, children } = setup();
		expect(texts(root, '.compass-lint-group > .tree-item-self .tree-item-inner')).toEqual(['3a-A', '4-B']);
		expect(texts(root, '.compass-lint-group > .tree-item-self .tree-item-flair')).toEqual(['2', '1']);
		expect(children.querySelectorAll('.compass-lint-issue')).toHaveLength(2);
		expect(row.getAttribute('aria-expanded')).toBe('true');
		expect(link).toHaveBeenCalledWith(expect.anything(), groups[0]);
	});

	it('collapses and expands on click', () => {
		const { row, children, collapsed } = setup();
		row.click();
		expect(collapsed()).toBe(true);
		expect(row.getAttribute('aria-expanded')).toBe('false');
		expect(row.querySelector('.collapse-icon')!.classList.contains('is-collapsed')).toBe(true);
		expect(children.style.display).toBe('none');
		row.click();
		expect(collapsed()).toBe(false);
		expect(children.style.display).toBe('');
	});

	it('opens the note rather than collapsing when the note link is clicked', () => {
		const { row, collapsed } = setup();
		row.querySelector<HTMLElement>('a')!.click();
		expect(collapsed()).toBe(false);
	});

	it('collapses with Enter or Space on the row, and only the row', () => {
		const { row, collapsed } = setup();
		expect(press(row, 'Enter')).toBe(true);
		expect(collapsed()).toBe(true);
		press(row, ' ');
		expect(collapsed()).toBe(false);
		expect(press(row, 'a')).toBe(false);
		press(row.querySelector('a')!, 'Enter');
		expect(collapsed()).toBe(false);
	});
});
