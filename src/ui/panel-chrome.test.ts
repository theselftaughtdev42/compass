// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import '../tests/support/dom';
import { press, texts } from '../tests/support/dom';
import { renderEmptyState, renderToolbar } from './panel-chrome';

function toolbar(options: Partial<Parameters<typeof renderToolbar>[1]> = {}) {
	const root = document.createElement('div');
	const onSelect = vi.fn();
	renderToolbar(root, { selected: 'all', onSelect, ...options });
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

	it('has no re-run icon unless asked', () => {
		expect(toolbar().root.querySelector('.compass-lint-rerun')).toBeNull();
	});

	it('shows the re-run icon, with a dot when stale, which re-runs on click', () => {
		const onClick = vi.fn();
		const { root } = toolbar({ rerun: { showStaleDot: true, onClick } });
		const rerun = root.querySelector<HTMLElement>('.compass-lint-rerun')!;
		expect(rerun.getAttribute('aria-label')).toBe('Re-run lint');
		expect(rerun.classList.contains('is-stale')).toBe(true);
		rerun.click();
		expect(onClick).toHaveBeenCalled();

		const fresh = toolbar({ rerun: { showStaleDot: false, onClick } }).root;
		expect(fresh.querySelector('.compass-lint-rerun')!.classList.contains('is-stale')).toBe(false);
	});
});

describe('renderEmptyState', () => {
	it('shows an icon and a line of text', () => {
		const root = document.createElement('div');
		renderEmptyState(root, { icon: 'play', text: 'Not run yet' });
		expect(root.querySelector<HTMLElement>('.compass-lint-empty-icon')!.dataset.icon).toBe('play');
		expect(texts(root, '.compass-lint-empty-text')).toEqual(['Not run yet']);
		expect(root.querySelector('button')).toBeNull();
	});

	it('adds a button when given one', () => {
		const root = document.createElement('div');
		const onClick = vi.fn();
		renderEmptyState(root, { icon: 'play', text: 'Not run yet', button: { text: 'Run lint', onClick } });
		const button = root.querySelector('button')!;
		expect(button.textContent).toBe('Run lint');
		button.click();
		expect(onClick).toHaveBeenCalled();
	});
});
