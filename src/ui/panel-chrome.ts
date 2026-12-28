import { setIcon } from 'obsidian';
import type { LintTabId } from '../lint/panel-state';

/** Any Compass panel tab: the lint tabs, and **Similar notes**, which isn't about lint. */
export type PanelTabId = LintTabId | 'similar';

const TABS: { id: PanelTabId; label: string }[] = [
	{ id: 'note', label: 'This note' },
	{ id: 'all', label: 'All notes' },
	{ id: 'similar', label: 'Similar notes' },
];

export interface ToolbarOptions {
	selected: PanelTabId;
	/** Whether to show the **Similar notes** tab. */
	showSimilarNotes: boolean;
	onSelect: (id: PanelTabId) => void;
}

/**
 * The panel's toolbar, a native `nav-header`: the tabs as a tablist on the left, with the arrow,
 * Home and End keys moving between them.
 */
export function renderToolbar(parent: HTMLElement, { selected, showSimilarNotes, onSelect }: ToolbarOptions): void {
	const tabs = TABS.filter(({ id }) => id !== 'similar' || showSimilarNotes);
	const bar = parent.createDiv({ cls: 'nav-header compass-lint-toolbar' });
	const tablist = bar.createDiv({ cls: 'compass-lint-tabs', attr: { role: 'tablist' } });
	tabs.forEach(({ id, label }, index) => {
		const isSelected = id === selected;
		const tab = tablist.createEl('button', {
			cls: 'compass-lint-tab',
			text: label,
			attr: {
				role: 'tab',
				id: tabButtonId(id),
				'aria-selected': String(isSelected),
				'aria-controls': panelId(id),
				tabindex: isSelected ? '0' : '-1',
			},
		});
		tab.toggleClass('is-active', isSelected);
		// Not registerDomEvent: the tab goes away on the next render, and its listeners with it.
		tab.addEventListener('click', () => onSelect(id));
		tab.addEventListener('keydown', (evt) => {
			const last = tabs.length - 1;
			const target = {
				ArrowLeft: index === 0 ? last : index - 1,
				ArrowRight: index === last ? 0 : index + 1,
				Home: 0,
				End: last,
			}[evt.key];
			const next = target === undefined ? undefined : tabs[target];
			if (!next) return;
			evt.preventDefault();
			onSelect(next.id);
		});
	});
}

export interface PanelAction {
	text: string;
	onSelect: () => void;
}

export interface EmptyStateOptions {
	icon: string;
	text: string;
	/** A link under the text. */
	link?: PanelAction;
}

/** A centred empty state: a muted Lucide icon, one short line and perhaps a link. */
export function renderEmptyState(parent: HTMLElement, { icon, text, link }: EmptyStateOptions): void {
	const state = parent.createDiv({ cls: 'compass-lint-empty-state' });
	setIcon(state.createDiv({ cls: 'compass-lint-empty-icon' }), icon);
	state.createDiv({ cls: 'compass-lint-empty-text', text });
	if (link) renderAction(state, link, 'compass-lint-empty-text');
}

/** A link that does something in the panel rather than open a note. */
export function renderAction(parent: HTMLElement, { text, onSelect }: PanelAction, cls?: string): void {
	// `href` makes it reachable by keyboard.
	const el = parent.createEl('a', { cls, text, attr: { href: '#' } });
	// Not registerDomEvent: the link goes away on the next render, and its listener with it.
	el.addEventListener('click', (evt) => {
		evt.preventDefault();
		onSelect();
	});
}

export function tabButtonId(id: PanelTabId): string {
	return `compass-lint-tab-${id}`;
}

export function panelId(id: PanelTabId): string {
	return `compass-lint-panel-${id}`;
}
