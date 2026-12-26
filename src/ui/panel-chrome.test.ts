// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import '../tests/support/dom';
import { press, texts } from '../tests/support/dom';
import { renderEmptyState, renderToolbar } from './panel-chrome';

function toolbar(options: Partial<Parameters<typeof renderToolbar>[1]> = {}) {
	const root = document.createElement('div');
	const onSelect = vi.fn();
	renderToolbar(root, { selected: 'all', showSimilarNotes: false, onSelect, ...options });
	const tab = (id: string) => root.querySelector<HTMLElement>(`#compass-lint-tab-${id}`)!;
	return { root, onSelect, tab };
}

describe('renderToolbar', () => {
	it('marks the selected tab and points each tab at its panel', () => {
		const { root, tab } = toolbar({ selected: 'note' });
		expect(texts(root, '[role=tab]')).toEqual(['This note', 'All notes']);
		expect(tab('note').getAttribute('aria-selected')).toBe('true');
		expect(tab('note').getAttribute('tabindex')).toBe('0');
		expect(tab('note').classList.contains('is-active')).toBe(true);
		expect(tab('all').getAttribute('aria-selected')).toBe('false');
		expect(tab('all').getAttribute('tabindex')).toBe('-1');
		expect(tab('all').getAttribute('aria-controls')).toBe('compass-lint-panel-all');
	});

	it('has a Similar notes tab only while the feature is on, and the keys reach it', () => {
		const { root, tab, onSelect } = toolbar({ showSimilarNotes: true });
		expect(texts(root, '[role=tab]')).toEqual(['This note', 'All notes', 'Similar notes']);
		press(tab('all'), 'ArrowRight');
		expect(onSelect).toHaveBeenLastCalledWith('similar');
		press(tab('note'), 'End');
		expect(onSelect).toHaveBeenLastCalledWith('similar');
	});

	it('selects a tab on click', () => {
		const { tab, onSelect } = toolbar();
		tab('note').click();
		expect(onSelect).toHaveBeenCalledWith('note');
	});

	it('moves between tabs with the arrow, Home and End keys, wrapping round', () => {
		const { tab, onSelect } = toolbar();
		expect(press(tab('note'), 'ArrowLeft')).toBe(true);
		expect(onSelect).toHaveBeenLastCalledWith('all');
		press(tab('note'), 'ArrowRight');
		expect(onSelect).toHaveBeenLastCalledWith('all');
		press(tab('all'), 'ArrowRight');
		expect(onSelect).toHaveBeenLastCalledWith('note');
		press(tab('all'), 'ArrowLeft');
		expect(onSelect).toHaveBeenLastCalledWith('note');
		press(tab('note'), 'End');
		expect(onSelect).toHaveBeenLastCalledWith('all');
		press(tab('all'), 'Home');
		expect(onSelect).toHaveBeenLastCalledWith('note');
	});

	it('ignores other keys', () => {
		const { tab, onSelect } = toolbar();
		expect(press(tab('all'), 'a')).toBe(false);
		expect(onSelect).not.toHaveBeenCalled();
	});

	it('holds only the tabs, with nothing to ask for a lint', () => {
		expect(toolbar().root.querySelectorAll('button')).toHaveLength(2);
	});
});

describe('renderEmptyState', () => {
	it('shows an icon and a line of text', () => {
		const root = document.createElement('div');
		renderEmptyState(root, { icon: 'loader', text: 'Linting…' });
		expect(root.querySelector<HTMLElement>('.compass-lint-empty-icon')!.dataset.icon).toBe('loader');
		expect(texts(root, '.compass-lint-empty-text')).toEqual(['Linting…']);
		expect(root.querySelector('button')).toBeNull();
	});
});
