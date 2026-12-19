// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import '../tests/support/dom';
import type CompassPlugin from '../main';
import type { LintRun, LintStore } from '../lint/lint-store';
import { addStatusBarItem } from './status-bar';

function setup() {
	const listeners = new Set<() => void>();
	const store = {
		run: null as LintRun | null,
		folderIsSet: true,
		missingFolder: null as string | null,
		autoLint: true,
		onChange: (cb: () => void) => (listeners.add(cb), () => listeners.delete(cb)),
	};
	const cleanups: (() => unknown)[] = [];
	const item = document.createElement('div');
	const plugin = {
		settings: { showInStatusBar: true },
		addStatusBarItem: () => item,
		register: (cb: () => unknown) => cleanups.push(cb),
		registerDomEvent: (el: HTMLElement, type: string, cb: () => void) => el.addEventListener(type, cb),
	};
	const onSelect = vi.fn(async () => {});
	addStatusBarItem(plugin as unknown as CompassPlugin, store as unknown as LintStore, onSelect);
	const change = () => listeners.forEach((cb) => cb());
	const hidden = () => item.classList.contains('compass-hidden');
	const label = () => item.querySelector('span:last-child')!.textContent;
	return { store, plugin, item, onSelect, change, hidden, label, cleanups, listeners };
}

const run = (issues: number): LintRun => ({
	notes: [],
	issues: Array.from({ length: issues }, () => ({}) as LintRun['issues'][number]),
	mainNotesFolder: 'Main',
	ranAt: 0,
});

describe('addStatusBarItem', () => {
	it('is a clickable item with the Compass icon, hidden until a run', () => {
		const { item, hidden } = setup();
		expect(item.classList.contains('mod-clickable')).toBe(true);
		expect(item.querySelector<HTMLElement>('.compass-status-bar-icon')!.dataset.icon).toBe('compass');
		expect(hidden()).toBe(true);
	});

	it('shows the issue count after each change', () => {
		const { store, change, hidden, label } = setup();
		store.run = run(2);
		change();
		expect(hidden()).toBe(false);
		expect(label()).toBe('2 issues');
		store.run = run(0);
		change();
		expect(label()).toBe('No issues');
		store.missingFolder = 'Main';
		change();
		expect(label()).toBe('Folder missing');
	});

	it('hides with the status bar setting off', () => {
		const { store, plugin, change, hidden } = setup();
		store.run = run(1);
		plugin.settings.showInStatusBar = false;
		change();
		expect(hidden()).toBe(true);
	});

	it('opens the panel on click', () => {
		const { item, onSelect } = setup();
		item.click();
		expect(onSelect).toHaveBeenCalled();
	});

	it('stops listening to the store on unload', () => {
		const { cleanups, listeners } = setup();
		expect(listeners.size).toBe(1);
		cleanups.forEach((cb) => cb());
		expect(listeners.size).toBe(0);
	});
});
