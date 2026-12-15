/** The parts of a workspace leaf that say whether it's showing. */
export interface ShowingLeaf {
	getRoot(): unknown;
	view: { containerEl: { isShown(): boolean } };
}

/**
 * True when `leaf` is the front tab in its group and its sidebar, if any, is expanded.
 * `sidebars` are the workspace's left and right splits. Matching them by identity, not
 * `instanceof`, matters: Obsidian mobile doesn't export the sidebar classes at runtime.
 */
export function isLeafShowing(leaf: ShowingLeaf, sidebars: readonly { collapsed: boolean }[]): boolean {
	const root = leaf.getRoot();
	if (sidebars.some((sidebar) => sidebar === root && sidebar.collapsed)) return false;
	return leaf.view.containerEl.isShown();
}
