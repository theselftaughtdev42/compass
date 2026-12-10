import { setIcon, setTooltip } from 'obsidian';
import { LintTabId } from '../lint/panel-state';

const TABS: { id: LintTabId; label: string }[] = [
	{ id: 'note', label: 'This note' },
	{ id: 'all', label: 'All notes' },
];

export interface ToolbarOptions {
	selected: LintTabId;
	onSelect: (id: LintTabId) => void;
	/** The **Re-run lint** icon, present only when the panel state shows it. */
	rerun?: RerunOptions;
}

export interface RerunOptions {
	/** Whether to mark the icon with a dot, shown alongside the stale notice. */
	showStaleDot: boolean;
	onClick: () => void;
}

/**
 * The panel's toolbar, a native `nav-header`: the tabs as a tablist on the left, with the arrow,
 * Home and End keys moving between them, and the **Re-run lint** icon on the right.
 */
export function renderToolbar(parent: HTMLElement, { selected, onSelect, rerun }: ToolbarOptions): void {
	const bar = parent.createDiv({ cls: 'nav-header compass-lint-toolbar' });
	const tablist = bar.createDiv({ cls: 'compass-lint-tabs', attr: { role: 'tablist' } });
	TABS.forEach(({ id, label }, index) => {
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
			const last = TABS.length - 1;
			const target = {
				ArrowLeft: index === 0 ? last : index - 1,
				ArrowRight: index === last ? 0 : index + 1,
				Home: 0,
				End: last,
			}[evt.key];
			const next = target === undefined ? undefined : TABS[target];
			if (!next) return;
			evt.preventDefault();
			onSelect(next.id);
		});
	});

	if (!rerun) return;
	const rerunEl = bar.createEl('button', {
		cls: 'clickable-icon nav-action-button compass-lint-rerun',
		attr: { 'aria-label': 'Re-run lint' },
	});
	setIcon(rerunEl, 'refresh-cw');
	rerunEl.toggleClass('is-stale', rerun.showStaleDot);
	setTooltip(rerunEl, 'Re-run lint');
	rerunEl.addEventListener('click', rerun.onClick);
}

export interface EmptyStateOptions {
	icon: string;
	text: string;
	button?: { text: string; onClick: () => void };
}

/** A centred empty state: a muted Lucide icon, one short line and an optional button. */
export function renderEmptyState(parent: HTMLElement, { icon, text, button }: EmptyStateOptions): void {
	const state = parent.createDiv({ cls: 'compass-lint-empty-state' });
	setIcon(state.createDiv({ cls: 'compass-lint-empty-icon' }), icon);
	state.createDiv({ cls: 'compass-lint-empty-text', text });
	if (!button) return;
	const buttonEl = state.createEl('button', { cls: 'mod-cta', text: button.text });
	// Not registerDomEvent: the button goes away on the next render, and its listener with it.
	buttonEl.addEventListener('click', button.onClick);
}

export function tabButtonId(id: LintTabId): string {
	return `compass-lint-tab-${id}`;
}

export function panelId(id: LintTabId): string {
	return `compass-lint-panel-${id}`;
}
