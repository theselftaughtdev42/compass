import { setIcon } from 'obsidian';
import type CompassPlugin from '../main';
import type { LintStore } from '../lint/lint-store';
import { statusBarLabel, statusBarState } from '../lint/status-bar-state';
import { COMPASS_ICON } from '../utils/constants';

/** Shows the vault's lint issue count in the status bar; selecting it calls `onSelect`. Desktop only. */
export function addStatusBarItem(plugin: CompassPlugin, store: LintStore, onSelect: () => Promise<void>): void {
	const item = plugin.addStatusBarItem();
	item.addClass('mod-clickable', 'compass-status-bar');
	setIcon(item.createSpan({ cls: 'compass-status-bar-icon' }), COMPASS_ICON);
	const label = item.createSpan();
	const render = () => {
		const state = statusBarState({ store, showInStatusBar: plugin.settings.showInStatusBar });
		item.toggleClass('compass-hidden', state.kind === 'hidden');
		if (state.kind !== 'hidden') label.setText(statusBarLabel(state));
	};
	plugin.register(store.onChange(render));
	plugin.registerDomEvent(item, 'click', () => void onSelect());
	render();
}
