// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../tests/support/dom';
import { texts } from '../tests/support/dom';
import type { TFile as ObsidianFile, WorkspaceLeaf } from 'obsidian';
import { AUTO_LINT_MS, LintSettings, LintStore } from '../lint/lint-store';
import type { CompassNoteInput } from '../compass-rules/lint';
import { DEFAULT_LINT_OPTIONS } from 'dotted-folgezettel';
import { TFile } from '../tests/support/obsidian';
import type { NoteIndex, NoteIndexState, SearchResult, SkippedNote } from '../similar-notes/note-index';
import { SimilarNotes } from '../similar-notes/similar-notes';
import { similarNotesDeps } from '../tests/support/similar-notes';
import { noteKind } from '../utils/folder-path';
import { CompassView } from './compass-view';

function note(basename: string, previous?: string): CompassNoteInput {
	return { path: `Main/${basename}.md`, basename, previous, heading: null };
}

/** 1-A is clean; 1a-B has no previous link; Readme has no ID. */
const NOTES = [note('1-A'), note('1a-B'), note('Readme')];

/** A Compass view over a real lint store and a fake vault holding `files`. */
async function setup({ settings = {}, notes = NOTES, active = null as string | null, lint = true, similarNotes = false } = {}) {
	const lintSettings: LintSettings = {
		mainNotesFolder: 'Main',
		sleepingFolder: '',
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
	/** Lets pending promises and any queued re-lint run. */
	const relint = () => vi.advanceTimersByTimeAsync(AUTO_LINT_MS);
	if (lint) {
		store.layoutReady();
		await vi.advanceTimersByTimeAsync(0);
	}
	const isMainNote = (file: ObsidianFile) => file.path.startsWith('Main/');
	const similarSettings = { similarNotes, voyageKeySecret: '' };
	const putToSleep = vi.fn();
	const establish = vi.fn();
	const tryAgain = vi.fn();
	const trySkippedAgain = vi.fn();
	const skipped: SkippedNote[] = [];
	/** What asking for similar notes finds. */
	const search = { result: { ok: true, notes: [] } as SearchResult };
	const folders = { mainNotesFolder: 'Main', sleepingFolder: 'Sleeping' };
	const similar = new SimilarNotes(
		similarNotesDeps({
			settings: () => similarSettings,
			hasSecret: (name) => name === 'voyage',
			index: () => ({ state: index.state, skipped, outOfDate: 0, findSimilar: async () => search.result, tryAgain, trySkippedAgain }),
			noteKind: (path) => (files.has(path) ? noteKind(path, folders) : null),
			mainNoteNames: () => [...files].filter((path) => path.startsWith('Main/')).map((path) => path.slice(5, -3)),
			putToSleep,
			establish,
		}),
	);
	/** Changes the Similar notes settings, as the settings tab does. */
	const setSimilar = (changed: Partial<typeof similarSettings>) => {
		Object.assign(similarSettings, changed);
		similar.refresh();
	};
	const indexListeners = new Set<() => void>();
	const index = {
		state: { kind: 'off' } as NoteIndexState,
		onStateChange: (listener: () => void) => (indexListeners.add(listener), () => indexListeners.delete(listener)),
	};
	/** Changes what the note index is doing. */
	const setIndex = (state: NoteIndexState) => {
		index.state = state;
		for (const listener of indexListeners) listener();
	};
	const view = new CompassView({ app } as unknown as WorkspaceLeaf, store, similar, index as unknown as NoteIndex, isMainNote);
	document.body.append(view.contentEl);
	await view.onOpen();
	const el = view.contentEl;
	const fire = (event: string, ...args: unknown[]) => handlers.get(event)?.(...args);
	const emptyText = () => texts(el, '.compass-lint-empty-text')[0];
	const groups = () => texts(el, '.compass-lint-group > .tree-item-self .tree-item-inner');
	return { view, store, relint, el, files, fire, emptyText, groups, openFile, getLeaf, lintSettings, vaultNotes, setSimilar, setIndex, similar, search, putToSleep, establish, tryAgain, trySkippedAgain, skipped };
}

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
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
			const { emptyText } = await setup({ settings: { mainNotesFolder: '' } });
			expect(emptyText()).toBe('Set your main notes folder in Settings → Compass to start linting.');
		});

		it('says the folder is missing, then shows results once it is back', async () => {
			const { emptyText, el, store, relint, lintSettings } = await setup({ settings: { mainNotesFolder: 'Gone' } });
			expect(emptyText()).toBe('Main notes folder not found: "Gone"');
			expect(el.querySelector('.compass-lint-empty-state button')).toBeNull();
			lintSettings.mainNotesFolder = 'Main';
			store.settingsChanged();
			await relint();
			expect(el.querySelector('.compass-lint-group')).not.toBeNull();
		});

		it('shows that it is linting before the first run', async () => {
			const { emptyText } = await setup({ lint: false });
			expect(emptyText()).toBe('Linting…');
		});
	});

	describe('All notes', () => {
		it('lists notes without a valid ID first, then the rest, each with its issues', async () => {
			const { el, groups } = await setup();
			expect(texts(el, '.compass-lint-section')).toEqual(['Notes without a valid ID', 'Notes with a valid ID']);
			expect(groups()).toEqual(['Readme', '1a-B']);
			expect(texts(el, '.compass-lint-summary')).toHaveLength(1);
			expect(el.querySelector('.compass-lint-meta')).toBeNull();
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
			const { store, relint, groups, vaultNotes } = await setup();
			vaultNotes.splice(2, 1);
			store.pathsChanged('Main/Readme.md');
			await relint();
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
			const { view, el, fire } = await setup({ active: 'Main/1-A.md' });
			view.selectTab('note');
			expect(el.querySelector<HTMLElement>('.compass-lint-empty-icon')!.dataset.icon).toBe('circle-check');
			fire('workspace:file-open', new TFile('Main/1a-B.md'));
			expect(texts(el, '.compass-lint-scope')).toEqual(['1a-B']);
			expect(vi.getTimerCount()).toBe(0);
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

	describe('Similar notes', () => {
		const tabs = (el: HTMLElement) => texts(el, '[role=tab]');
		const selected = (el: HTMLElement) => texts(el, '[role=tab][aria-selected=true]');

		it('shows and hides its tab as the feature is turned on and off', async () => {
			const { el, setSimilar } = await setup();
			expect(tabs(el)).toEqual(['This note', 'All notes']);
			setSimilar({ similarNotes: true });
			expect(tabs(el)).toEqual(['This note', 'All notes', 'Similar notes']);
			expect(selected(el)).toEqual(['All notes']);
			setSimilar({ similarNotes: false });
			expect(tabs(el)).toEqual(['This note', 'All notes']);
		});

		it('says a key is needed, then how preparing the notes is going', async () => {
			const { view, emptyText, setSimilar, setIndex } = await setup({ similarNotes: true });
			view.selectTab('similar');
			expect(emptyText()).toBe('Similar notes needs your Voyage key. Add it in Settings → Compass.');
			setSimilar({ voyageKeySecret: 'voyage' });
			setIndex({ kind: 'waiting' });
			expect(emptyText()).toBe('Waiting for the lint to finish…');
			setIndex({ kind: 'starting' });
			expect(emptyText()).toBe('Checking which notes to prepare…');
			setIndex({ kind: 'preparing', done: 40, total: 900 });
			expect(emptyText()).toBe('Preparing your notes: 40 of 900');
			setIndex({ kind: 'ready', total: 900, waiting: 0 });
			expect(emptyText()).toContain('Ready: 900 notes prepared. Run "Find similar notes" on a note');
			setIndex({ kind: 'ready', total: 899, waiting: 1 });
			expect(emptyText()).toContain('Ready: 899 notes prepared. 1 changed note is to be updated soon.');
			setIndex({ kind: 'ready', total: 898, waiting: 2 });
			expect(emptyText()).toContain('2 changed notes are to be updated soon.');
			setIndex({ kind: 'preparing', done: 1, total: 9, delay: 'failing' });
			expect(emptyText()).toBe("Preparing your notes: 1 of 9. Voyage isn't answering as expected, so Compass will try again soon.");
			setIndex({ kind: 'preparing', done: 1, total: 9, delay: 'slowed' });
			expect(emptyText()).toContain('1 of 9. This takes longer');
			setIndex({ kind: 'offline' });
			expect(emptyText()).toBe("Compass can't reach Voyage. It carries on once you are back online.");
			setIndex({ kind: 'stopped', reason: 'rejected-key' });
			expect(emptyText()).toContain('has stopped. Voyage rejected your key.');
		});

		/** A view on the tab, with a key. */
		async function withKey(options: Parameters<typeof setup>[0] = {}) {
			const all = await setup({ similarNotes: true, ...options });
			all.setSimilar({ voyageKeySecret: 'voyage' });
			all.view.selectTab('similar');
			return all;
		}

		describe('once asked', () => {
			/** Asks about a note outside the main notes, with `result` found. */
			async function asked(result: SearchResult) {
				const all = await withKey();
				all.files.add('Inbox/Idea.md').add('Sleeping/Old.md');
				all.setIndex({ kind: 'ready', total: 2, waiting: 0 });
				all.search.result = result;
				const ask = async (path: string) => {
					all.similar.ask(path);
					await vi.advanceTimersByTimeAsync(0);
				};
				await ask('Inbox/Idea.md');
				return { ...all, ask, panel: () => texts(all.el, '[role=tabpanel]')[0] };
			}
			const FOUND: SearchResult = {
				ok: true,
				notes: [
					{ path: 'Main/1a-B.md', similarity: 0.9 },
					{ path: 'Sleeping/Old.md', similarity: 0.6 },
				],
			};

			it('lists similar notes, which open, with strength and place', async () => {
				const { el, openFile } = await asked(FOUND);
				expect(texts(el, '.compass-lint-summary')).toEqual(['Idea']);
				expect(texts(el, '.compass-similar-note-name')).toEqual(['1a-B', 'Old']);
				expect(texts(el, '.compass-similar-strength')).toEqual(['Strong', 'Weak']);
				expect(texts(el, '.compass-similar-place')).toEqual(['Next note: 1b', 'Sleeping']);
				expect(texts(el, '.compass-similar-new-chain')).toEqual(['New chain: 2a']);
				el.querySelector<HTMLElement>('.compass-similar-note a.internal-link')!.click();
				await Promise.resolve();
				expect(openFile).toHaveBeenCalledWith(expect.objectContaining({ path: 'Main/1a-B.md' }));
				expect(texts(el, '.compass-similar-note-name')).toHaveLength(2);
			});

			it('establishes the note at the place or new chain picked', async () => {
				const { el, establish } = await asked(FOUND);
				el.querySelector<HTMLElement>('.compass-similar-place button')!.click();
				expect(establish).toHaveBeenLastCalledWith('Inbox/Idea.md', 'Main/1a-B.md');
				el.querySelector<HTMLElement>('.compass-similar-new-chain button')!.click();
				expect(establish).toHaveBeenLastCalledWith('Inbox/Idea.md', null);
			});

			it('says nothing is similar, still offering a new chain and putting the note to sleep', async () => {
				const { el, emptyText, putToSleep, ask } = await asked({ ok: true, notes: [] });
				expect(emptyText()).toBe('No similar notes found.');
				expect(texts(el, '.compass-similar-new-chain')).toEqual(['New chain: 2a']);
				el.querySelector<HTMLElement>('.compass-similar-sleep')!.click();
				expect(putToSleep).toHaveBeenCalledWith('Inbox/Idea.md');
				await ask('Sleeping/Old.md');
				expect(el.querySelector('.compass-similar-new-chain')).not.toBeNull();
				expect(el.querySelector('.compass-similar-sleep')).toBeNull();
			});

			it('says why it failed and tries again', async () => {
				const { el, emptyText, search } = await asked({ ok: false, reason: 'offline' });
				expect(emptyText()).toBe(`Couldn't find notes similar to "Idea". Compass couldn't reach Voyage.`);
				search.result = FOUND;
				el.querySelector<HTMLElement>('.compass-lint-empty-state a')!.click();
				await vi.advanceTimersByTimeAsync(0);
				expect(texts(el, '.compass-similar-note-name')).toHaveLength(2);
			});
		});

		it('names the notes left out, by reason, and offers to try them again', async () => {
			const { el, setIndex, skipped, trySkippedAgain } = await withKey();
			setIndex({ kind: 'ready', total: 2, waiting: 0 });
			expect(el.querySelector('.compass-similar-skipped')).toBeNull();
			skipped.push({ path: 'Main/1a-B.md', reason: 'too-long' }, { path: 'Sleeping/Old.md', reason: 'text-refused' });
			setIndex({ kind: 'ready', total: 2, waiting: 0 });
			expect(texts(el, '.compass-similar-skipped-note')).toEqual(['Old', '1a-B']);
			expect(texts(el, '.compass-similar-skipped .compass-lint-hint')[0]).toContain('Voyage refused these notes.');
			el.querySelector<HTMLElement>('.compass-similar-skipped > a')!.click();
			expect(trySkippedAgain).toHaveBeenCalledTimes(1);
		});

		it('offers to go on preparing notes once it has stopped', async () => {
			const { el, setIndex, tryAgain } = await withKey();
			setIndex({ kind: 'stopped', reason: 'offline' });
			el.querySelector<HTMLElement>('.compass-lint-empty-state a')!.click();
			expect(tryAgain).toHaveBeenCalledTimes(1);
		});

		it('links to the lint issues that hold it up', async () => {
			const { el, emptyText, setIndex } = await withKey();
			setIndex({ kind: 'lint-issues' });
			expect(emptyText()).toContain('on hold while your main notes have lint issues');
			el.querySelector<HTMLElement>('.compass-lint-empty-state a')!.click();
			expect(selected(el)).toEqual(['All notes']);
			expect(el.querySelector('.compass-lint-group')).not.toBeNull();
		});

		it('says when the main notes folder is not set or is missing', async () => {
			const unset = await withKey({ settings: { mainNotesFolder: '' } });
			unset.setIndex({ kind: 'no-usable-folder' });
			expect(unset.emptyText()).toBe('Set your main notes folder in Settings → Compass to use Similar notes.');
			const missing = await withKey({ settings: { mainNotesFolder: 'Gone' } });
			missing.setIndex({ kind: 'no-usable-folder' });
			expect(missing.emptyText()).toBe('Main notes folder not found: "Gone"');
		});

		it('keeps focus on its tab as progress is drawn, and redraws no other tab', async () => {
			const { view, el, setIndex } = await withKey();
			setIndex({ kind: 'preparing', done: 1, total: 2 });
			expect(document.activeElement?.id).toBe('compass-lint-tab-similar');
			view.selectTab('all');
			const before = el.querySelector('.compass-lint-panel');
			setIndex({ kind: 'preparing', done: 2, total: 2 });
			expect(el.querySelector('.compass-lint-panel')).toBe(before);
		});

		it('names the chosen key when this device lacks it', async () => {
			const { view, emptyText, setSimilar } = await setup({ similarNotes: true });
			view.selectTab('similar');
			for (const name of ['old', 'older']) {
				setSimilar({ voyageKeySecret: name });
				expect(emptyText()).toBe(
					`Similar notes needs your Voyage key. Add it under the name "${name}" in Settings → Compass.`,
				);
			}
		});

		it('shows the same whatever the lint state', async () => {
			const { view, emptyText } = await setup({ similarNotes: true, settings: { mainNotesFolder: '' } });
			view.selectTab('similar');
			expect(emptyText()).toContain('Voyage key');
		});

		it('moves to All notes when turned off, without taking focus or coming back when turned on', async () => {
			const { view, el, groups, setSimilar } = await setup({ similarNotes: true });
			view.selectTab('similar');
			(document.activeElement as HTMLElement).blur();
			setSimilar({ similarNotes: false });
			expect(selected(el)).toEqual(['All notes']);
			expect(groups()).toEqual(['Readme', '1a-B']);
			expect(document.activeElement).toBe(document.body);
			setSimilar({ similarNotes: true });
			expect(selected(el)).toEqual(['All notes']);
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
});
