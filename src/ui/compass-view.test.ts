// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../tests/support/dom';
import { texts } from '../tests/support/dom';
import type { TFile as ObsidianFile, WorkspaceLeaf } from 'obsidian';
import { LintSettings, LintStore } from '../lint/lint-store';
import type { CompassNoteInput } from '../compass-rules/lint';
import { DEFAULT_LINT_OPTIONS } from 'dotted-folgezettel';
import { TFile } from '../tests/support/obsidian';
import { CompassView } from './compass-view';

function note(basename: string, previous?: string): CompassNoteInput {
	return { path: `Main/${basename}.md`, basename, previous, heading: null };
}

/** 1-A is clean; 1a-B has no previous link; Readme has no ID. */
const NOTES = [note('1-A'), note('1a-B'), note('Readme')];

/** A Compass view over a real lint store and a fake vault holding `files`. */
async function setup({ settings = {}, notes = NOTES, active = null as string | null, lint = true } = {}) {
	const lintSettings: LintSettings = {
		mainNotesFolder: 'Main',
		sleepingFolder: '',
		autoLint: true,
		options: DEFAULT_LINT_OPTIONS,
		...settings,
	};
	const vaultNotes = [...notes];
	const files = new Set([...notes.map((n) => n.path), 'Other/Doc.md']);
	const store = new LintStore({
		collect: async ({ mainNotesFolder }) => (mainNotesFolder === 'Main' ? [...vaultNotes] : null),
		settings: () => lintSettings,
	});
	const handlers = new Map<string, (...args: unknown[]) => void>();
	const on = (source: string) => (name: string, cb: (...args: unknown[]) => void) => {
		handlers.set(`${source}:${name}`, cb);
		return cb;
	};
	const openFile = vi.fn(async () => {});
	const getLeaf = vi.fn(() => ({ openFile }));
	const app = {
		vault: {
			on: on('vault'),
			getFileByPath: (path: string) => (files.has(path) ? new TFile(path) : null),
		},
		workspace: {
			on: on('workspace'),
			getActiveFile: () => (active ? new TFile(active) : null),
			getLeaf,
		},
	};
	if (lint) await store.lint();
	const isMainNote = (file: ObsidianFile) => file.path.startsWith('Main/');
	const view = new CompassView({ app } as unknown as WorkspaceLeaf, store, isMainNote);
	document.body.append(view.contentEl);
	await view.onOpen();
	const el = view.contentEl;
	const fire = (event: string, ...args: unknown[]) => handlers.get(event)?.(...args);
	const emptyText = () => texts(el, '.compass-lint-empty-text')[0];
	const groups = () => texts(el, '.compass-lint-group > .tree-item-self .tree-item-inner');
	return { view, store, el, files, fire, emptyText, groups, openFile, getLeaf, lintSettings, vaultNotes };
}

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
	vi.setSystemTime(new Date(2026, 11, 15, 9, 30, 5));
});

afterEach(() => {
	vi.useRealTimers();
	document.body.replaceChildren();
});

describe('CompassView', () => {
	it('names itself Compass, with the Compass icon', async () => {
		const { view } = await setup();
		expect(view.getViewType()).toBe('compass');
		expect(view.getDisplayText()).toBe('Compass');
		expect(view.getIcon()).toBe('compass');
	});

	describe('before results', () => {
		it('asks for a main notes folder when none is set', async () => {
			const { emptyText, el } = await setup({ settings: { mainNotesFolder: '' } });
			expect(emptyText()).toBe('Set your main notes folder in Settings → Compass to start linting.');
			expect(el.querySelector('.compass-lint-rerun')).toBeNull();
		});

		it('offers to try again when the folder is missing', async () => {
			const { emptyText, el, store, lintSettings } = await setup({ settings: { mainNotesFolder: 'Gone' } });
			expect(emptyText()).toBe('Main notes folder not found: "Gone"');
			lintSettings.mainNotesFolder = 'Main';
			el.querySelector<HTMLElement>('.compass-lint-empty-state button')!.click();
			await vi.waitFor(() => expect(store.run).not.toBeNull());
			expect(el.querySelector('.compass-lint-group')).not.toBeNull();
		});

		it('shows that it is linting while automatic lint has not run yet', async () => {
			const { emptyText } = await setup({ lint: false });
			expect(emptyText()).toBe('Linting…');
		});

		it('offers to run lint when automatic lint is off', async () => {
			const { emptyText, el, store } = await setup({ lint: false, settings: { autoLint: false } });
			expect(emptyText()).toBe('Not run yet');
			el.querySelector<HTMLElement>('.compass-lint-empty-state button')!.click();
			await vi.waitFor(() => expect(store.run).not.toBeNull());
			expect(emptyText()).toBeUndefined();
		});
	});

	describe('All notes', () => {
		it('lists notes without a valid ID first, then the rest, each with its issues', async () => {
			const { el, groups } = await setup();
			expect(texts(el, '.compass-lint-section')).toEqual(['Notes without a valid ID', 'Notes with a valid ID']);
			expect(groups()).toEqual(['Readme', '1a-B']);
			expect(texts(el, '.compass-lint-summary')).toHaveLength(1);
			expect(texts(el, '.compass-lint-meta div').at(-1)).toMatch(/^Last run /);
			expect(el.querySelector('[role=tabpanel]')!.id).toBe('compass-lint-panel-all');
		});

		it('leaves out the section headings when every note has a valid ID', async () => {
			const { el, groups } = await setup({ notes: [note('1-A'), note('1a-B')] });
			expect(texts(el, '.compass-lint-section')).toEqual([]);
			expect(groups()).toEqual(['1a-B']);
		});

		it('shows a clean state when there are no issues', async () => {
			const { el } = await setup({ notes: [note('1-A')] });
			expect(el.querySelector<HTMLElement>('.compass-lint-empty-icon')!.dataset.icon).toBe('circle-check');
			expect(el.querySelector('.compass-lint-summary')).toBeNull();
		});

		it('re-renders when the store changes', async () => {
			const { store, groups, vaultNotes } = await setup();
			vaultNotes.splice(2, 1);
			await store.lint();
			expect(groups()).toEqual(['1a-B']);
		});
	});

	describe('This note', () => {
		it('shows the active main note and its issues without group headings', async () => {
			const { view, el } = await setup({ active: 'Main/1a-B.md' });
			view.selectTab('note');
			expect(texts(el, '.compass-lint-scope')).toEqual(['1a-B']);
			expect(el.querySelector('.compass-lint-scope a')).toBeNull();
			expect(el.querySelector('.compass-lint-group')).toBeNull();
			expect(el.querySelectorAll('.compass-lint-issues .compass-lint-issue')).toHaveLength(1);
			expect(document.activeElement?.id).toBe('compass-lint-tab-note');
		});

		it('says why there is no report for the active file', async () => {
			const { view, emptyText, fire, files } = await setup();
			view.selectTab('note');
			expect(emptyText()).toBe('No active note');
			fire('workspace:file-open', new TFile('Other/Doc.md'));
			expect(emptyText()).toBe(`"Doc" isn't a main note`);
			files.add('Main/2-New.md');
			fire('workspace:file-open', new TFile('Main/2-New.md'));
			expect(emptyText()).toBe(`"2-New" wasn't in the last run`);
			fire('workspace:file-open', null);
			expect(emptyText()).toBe('No active note');
		});

		it('follows the active note as it changes, without linting', async () => {
			const { view, el, store, fire } = await setup({ active: 'Main/1-A.md' });
			const lint = vi.spyOn(store, 'lint');
			view.selectTab('note');
			expect(el.querySelector<HTMLElement>('.compass-lint-empty-icon')!.dataset.icon).toBe('circle-check');
			fire('workspace:file-open', new TFile('Main/1a-B.md'));
			expect(texts(el, '.compass-lint-scope')).toEqual(['1a-B']);
			expect(lint).not.toHaveBeenCalled();
		});

		it('switches to the tab selected in the toolbar', async () => {
			const { el } = await setup({ active: 'Main/1a-B.md' });
			el.querySelector<HTMLElement>('#compass-lint-tab-note')!.click();
			expect(el.querySelector('[role=tabpanel]')!.id).toBe('compass-lint-panel-note');
			expect(texts(el, '.compass-lint-scope')).toEqual(['1a-B']);
		});

		it('does not re-render when the active note is opened again', async () => {
			const { view, el, fire } = await setup({ active: 'Main/1a-B.md' });
			view.selectTab('note');
			const before = el.querySelector('.compass-lint-panel');
			fire('workspace:file-open', new TFile('Main/1a-B.md'));
			expect(el.querySelector('.compass-lint-panel')).toBe(before);
		});

		it('shows that it is linting with a note active before the first run', async () => {
			const { view, emptyText } = await setup({ lint: false, active: 'Main/1a-B.md' });
			view.selectTab('note');
			expect(emptyText()).toBe('Linting…');
		});

		it('follows a rename of the active note', async () => {
			const { view, el, fire, files } = await setup({ active: 'Main/1a-B.md' });
			view.selectTab('note');
			files.delete('Main/1a-B.md');
			files.add('Main/1a-Bee.md');
			fire('vault:rename', new TFile('Main/1a-Bee.md'), 'Main/1a-B.md');
			vi.runAllTimers();
			// The run has no note at the new path yet.
			expect(texts(el, '.compass-lint-empty-text')).toEqual([`"1a-Bee" wasn't in the last run`]);
		});
	});

	describe('note links', () => {
		it('opens a note, in a new tab with the mod key', async () => {
			const { el, getLeaf, openFile } = await setup();
			const link = el.querySelector<HTMLElement>('.compass-lint-group a.internal-link')!;
			link.click();
			await Promise.resolve();
			expect(getLeaf).toHaveBeenLastCalledWith(false);
			expect(openFile).toHaveBeenCalledWith(expect.objectContaining({ path: 'Main/Readme.md' }));
			link.dispatchEvent(new MouseEvent('click', { ctrlKey: true, bubbles: true }));
			expect(getLeaf).toHaveBeenLastCalledWith(true);
		});

		it('does nothing for a note deleted since the render', async () => {
			const { el, files, openFile } = await setup();
			files.delete('Main/Readme.md');
			el.querySelector<HTMLElement>('.compass-lint-group a.internal-link')!.click();
			expect(openFile).not.toHaveBeenCalled();
		});

		it('greys out a deleted note and brings it back when restored', async () => {
			const { el, files, fire } = await setup();
			files.delete('Main/Readme.md');
			fire('vault:delete', new TFile('Main/Readme.md'));
			vi.runAllTimers();
			expect(texts(el, '.compass-lint-missing')).toEqual(['Readme']);
			files.add('Main/Readme.md');
			fire('vault:create', new TFile('Main/Readme.md'));
			vi.runAllTimers();
			expect(texts(el, '.compass-lint-missing')).toEqual([]);
		});

		it('ignores changes to notes it does not link to', async () => {
			const { el, fire } = await setup();
			const before = el.querySelector('.compass-lint-panel');
			fire('vault:delete', new TFile('Other/Doc.md'));
			fire('vault:rename', new TFile('Other/Doc2.md'), 'Other/Doc.md');
			vi.runAllTimers();
			expect(el.querySelector('.compass-lint-panel')).toBe(before);
		});
	});

	it('shows the time of a run today, and the date too once the day has passed', async () => {
		const { view, el } = await setup();
		const lastRun = () => texts(el, '.compass-lint-meta div').at(-1);
		expect(lastRun()).toBe('Last run 9:30:05 AM');
		vi.setSystemTime(new Date(2026, 11, 16, 8, 0, 0));
		view.selectTab('all');
		expect(lastRun()).toBe('Last run Dec 15, 2026 9:30:05 AM');
	});

	it('marks results stale when automatic lint is off and a main note changes', async () => {
		const { el, store } = await setup({ settings: { autoLint: false } });
		expect(el.querySelector('.compass-lint-stale')).toBeNull();
		store.mainNoteChanged('Main/1-A.md');
		expect(texts(el, '.compass-lint-stale-text')).toEqual(['Results may be out of date']);
		expect(el.querySelector('.compass-lint-rerun')!.classList.contains('is-stale')).toBe(true);
	});
});
