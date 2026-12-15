import { describe, expect, it } from 'vitest';
import { isLeafShowing, ShowingLeaf } from './leaf-showing';

function leaf(root: unknown, shown = true): ShowingLeaf {
	return { getRoot: () => root, view: { containerEl: { isShown: () => shown } } };
}

describe('isLeafShowing', () => {
	// Plain objects stand in for the sidebars, as on Obsidian mobile, where the sidebar classes aren't exported.
	const left = { collapsed: false };
	const right = { collapsed: true };

	it('is false in a collapsed sidebar, even when the tab is in front', () => {
		expect(isLeafShowing(leaf(right), [left, right])).toBe(false);
	});

	it('is true in an expanded sidebar when the tab is in front', () => {
		expect(isLeafShowing(leaf(left), [left, right])).toBe(true);
	});

	it('is false in an expanded sidebar when the tab is behind another', () => {
		expect(isLeafShowing(leaf(left, false), [left, right])).toBe(false);
	});

	it('goes by the tab alone outside the sidebars', () => {
		const main = { collapsed: true };
		expect(isLeafShowing(leaf(main), [left, right])).toBe(true);
		expect(isLeafShowing(leaf(main, false), [left, right])).toBe(false);
	});
});
