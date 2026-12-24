import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CompassNoteInput } from '../compass-rules/lint';
import { DEFAULT_LINT_OPTIONS } from 'dotted-folgezettel';
import { NoteFolders } from '../utils/folder-path';
import { AUTO_LINT_MS, LintSettings, LintStore } from './lint-store';

function note(basename: string): CompassNoteInput {
	return { path: `Main/${basename}.md`, basename, previous: undefined, heading: null };
}

/** A store over a fake vault whose main notes, folder and settings each test can change. */
function setup(overrides: Partial<LintSettings> = {}) {
	const settings: LintSettings = {
		mainNotesFolder: 'Main',
		sleepingFolder: '',
		autoLint: true,
		options: DEFAULT_LINT_OPTIONS,
		...overrides,
	};
	const vault = { notes: [note('1-One')], folderExists: true };
	/** Pending collects, when `hold` is set: resolve one to finish its lint. */
	const held: (() => void)[] = [];
	let hold = false;
	const collect = vi.fn(async ({ mainNotesFolder: folder }: NoteFolders) => {
		const result = vault.folderExists && folder === settings.mainNotesFolder ? [...vault.notes] : null;
		if (hold) await new Promise<void>((resolve) => held.push(resolve));
		return result;
	});
	const store = new LintStore({ collect, settings: () => settings });
	const changes = vi.fn();
	store.onChange(changes);
	return {
		store,
		settings,
		vault,
		collect,
		changes,
		held,
		holdCollects: (on: boolean) => (hold = on),
	};
}

/** Lets pending promises settle. */
const settle = () => vi.advanceTimersByTimeAsync(0);
/** Runs out the auto-lint debounce and lets the lint finish. */
const afterDebounce = () => vi.advanceTimersByTimeAsync(AUTO_LINT_MS);

beforeEach(() => {
	vi.useFakeTimers();
	// The store uses `window` timers, as Obsidian asks; Node has no `window`.
	vi.stubGlobal('window', {
		setTimeout: (handler: () => void, ms: number) => setTimeout(handler, ms),
		clearTimeout: (id: number) => clearTimeout(id),
	});
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('LintStore', () => {
	it('has no run before the first lint', () => {
		const { store } = setup();
		expect(store.run).toBeNull();
		expect(store.missingFolder).toBeNull();
		expect(store.stale).toBe(false);
	});

	it('lints the main notes folder and tells listeners', async () => {
		const { store, changes } = setup();
		await store.lint();
		expect(store.run?.notes.map((n) => n.basename)).toEqual(['1-One']);
		expect(store.run?.mainNotesFolder).toBe('Main');
		expect(changes).toHaveBeenCalledTimes(1);
	});

	it('finds lint issues', async () => {
		const { store, vault } = setup();
		vault.notes = [note('1-One'), note('1-Again')];
		await store.lint();
		expect(store.run?.issues.map((i) => i.kind)).toContain('duplicate-id');
	});

	it('reports a missing main notes folder, and clears it once a lint finds the folder', async () => {
		const { store, vault } = setup();
		vault.folderExists = false;
		await store.lint();
		expect(store.missingFolder).toBe('Main');
		vault.folderExists = true;
		await store.lint();
		expect(store.missingFolder).toBeNull();
		expect(store.run).not.toBeNull();
	});

	it('wipes the run once a lint finds the main notes folder missing', async () => {
		const { store, vault } = setup();
		await store.lint();
		vault.folderExists = false;
		await store.lint();
		expect(store.run).toBeNull();
		expect(store.stale).toBe(false);
	});

	it('reads nothing and keeps no run with no main notes folder set', async () => {
		const { store, settings, collect } = setup();
		await store.lint();
		settings.mainNotesFolder = '';
		await store.lint();
		expect(store.folderIsSet).toBe(false);
		expect(collect).toHaveBeenCalledTimes(1);
		expect(store.run).toBeNull();
		expect(store.missingFolder).toBeNull();
	});

	it('clears the stale flag and tells listeners once the main notes folder is unset', async () => {
		const { store, settings, changes } = setup({ autoLint: false });
		await store.lint();
		store.mainNoteChanged('Main/1-One.md');
		changes.mockClear();
		settings.mainNotesFolder = '';
		await store.lint();
		expect(store.stale).toBe(false);
		expect(changes).toHaveBeenCalledTimes(1);
	});

	it("doesn't lint on a change before the first lint", async () => {
		const { store, collect } = setup();
		store.mainNoteChanged('Main/1-One.md');
		await afterDebounce();
		expect(collect).not.toHaveBeenCalled();
	});

	describe('with Lint automatically on', () => {
		it('lints once the workspace layout is ready', async () => {
			const { store, collect } = setup();
			store.layoutReady();
			await settle();
			expect(collect).toHaveBeenCalledTimes(1);
			expect(store.run).not.toBeNull();
		});

		it('lints after a setting changes, even before the first lint', async () => {
			const { store, collect } = setup();
			store.settingsChanged();
			await afterDebounce();
			expect(collect).toHaveBeenCalledTimes(1);
		});

		it("tells listeners but doesn't lint after a setting the lint doesn't read changes", async () => {
			const { store, collect, changes } = setup();
			store.settingsChanged({ affectsResults: false });
			await afterDebounce();
			expect(collect).not.toHaveBeenCalled();
			expect(changes).toHaveBeenCalledTimes(1);
		});

		it('lints once Lint automatically is turned on', async () => {
			const { store, settings, collect } = setup({ autoLint: false });
			settings.autoLint = true;
			store.autoLintChanged();
			await afterDebounce();
			expect(collect).toHaveBeenCalledTimes(1);
		});

		it('picks up a main note change made while the first lint is in flight', async () => {
			const { store, vault, held, holdCollects, collect } = setup();
			holdCollects(true);
			store.layoutReady();
			await settle();
			vault.notes = [note('1-One'), note('2-Two')];
			store.mainNoteChanged('Main/2-Two.md');
			holdCollects(false);
			held[0]?.();
			await settle();
			await afterDebounce();
			expect(collect).toHaveBeenCalledTimes(2);
			expect(store.run?.notes).toHaveLength(2);
		});

		it('re-lints once after a burst of main note changes', async () => {
			const { store, vault, collect } = setup();
			await store.lint();
			vault.notes = [note('1-One'), note('2-Two')];
			store.mainNoteChanged('Main/1-One.md');
			await vi.advanceTimersByTimeAsync(AUTO_LINT_MS / 2);
			store.mainNoteChanged('Main/2-Two.md');
			await vi.advanceTimersByTimeAsync(AUTO_LINT_MS / 2);
			expect(collect).toHaveBeenCalledTimes(1);
			await afterDebounce();
			expect(collect).toHaveBeenCalledTimes(2);
			expect(store.run?.notes).toHaveLength(2);
		});

		it('ignores changes outside the main notes folder', async () => {
			const { store, collect } = setup();
			await store.lint();
			store.mainNoteChanged('Inbox/idea.md');
			store.mainNoteChanged('Main/picture.png');
			await afterDebounce();
			expect(collect).toHaveBeenCalledTimes(1);
		});

		it('ignores changes to sleeping notes, even inside the main notes folder', async () => {
			const { store, collect } = setup({ sleepingFolder: 'Main/Sleeping' });
			await store.lint();
			store.mainNoteChanged('Main/Sleeping/Idea.md');
			store.mainNoteChanged('Main/Sleeping/Sub/Idea.md', 'Main/Sleeping/Idea.md');
			await afterDebounce();
			expect(collect).toHaveBeenCalledTimes(1);
			expect(collect).toHaveBeenCalledWith({ mainNotesFolder: 'Main', sleepingFolder: 'Main/Sleeping' });
		});

		it.each([
			['into', 'Main/Sleeping/Idea.md', 'Main/Inbox/Idea.md'],
			['out of', 'Main/1-One.md', 'Main/Sleeping/Idea.md'],
		])('counts a move %s the Sleeping folder', async (_, path, oldPath) => {
			const { store, collect } = setup({ sleepingFolder: 'Main/Sleeping' });
			await store.lint();
			store.mainNoteChanged(path, oldPath);
			await afterDebounce();
			expect(collect).toHaveBeenCalledTimes(2);
		});

		it('counts a rename into or out of the main notes folder', async () => {
			const { store, collect } = setup();
			await store.lint();
			store.mainNoteChanged('Inbox/1-One.md', 'Main/1-One.md');
			await afterDebounce();
			expect(collect).toHaveBeenCalledTimes(2);
		});

		it('re-lints after a setting changes', async () => {
			const { store, collect } = setup();
			await store.lint();
			store.settingsChanged();
			await afterDebounce();
			expect(collect).toHaveBeenCalledTimes(2);
		});

		it('re-lints after a setting changes while the main notes folder is missing', async () => {
			const { store, vault, collect } = setup();
			vault.folderExists = false;
			await store.lint();
			vault.folderExists = true;
			store.settingsChanged();
			await afterDebounce();
			expect(collect).toHaveBeenCalledTimes(2);
			expect(store.missingFolder).toBeNull();
		});

		it('re-lints after a main note changes while the main notes folder is missing', async () => {
			const { store, vault, collect } = setup();
			vault.folderExists = false;
			await store.lint();
			vault.folderExists = true;
			store.mainNoteChanged('Main/1-One.md');
			await afterDebounce();
			expect(collect).toHaveBeenCalledTimes(2);
			expect(store.missingFolder).toBeNull();
		});

		it('tells listeners once Lint automatically is turned on', () => {
			const { store, settings, changes } = setup({ autoLint: false });
			settings.autoLint = true;
			store.autoLintChanged();
			expect(changes).toHaveBeenCalledTimes(1);
		});

		it('drops a lint in flight once a setting change queues a re-lint', async () => {
			const { store, held, holdCollects } = setup();
			holdCollects(true);
			const inFlight = store.lint();
			await settle();
			store.settingsChanged();
			await afterDebounce();
			held[0]?.();
			await inFlight;
			expect(store.run).toBeNull();
			held[1]?.();
			await settle();
			expect(store.run).not.toBeNull();
		});

		it('never marks the run stale', async () => {
			const { store } = setup();
			await store.lint();
			store.mainNoteChanged('Main/1-One.md');
			expect(store.stale).toBe(false);
		});
	});

	describe('with Lint automatically off', () => {
		it("doesn't lint when the workspace layout is ready", async () => {
			const { store, collect } = setup({ autoLint: false });
			store.layoutReady();
			await afterDebounce();
			expect(collect).not.toHaveBeenCalled();
		});

		it('marks the run stale after a main note changes, without linting', async () => {
			const { store, collect, changes } = setup({ autoLint: false });
			await store.lint();
			store.mainNoteChanged('Main/1-One.md');
			expect(store.stale).toBe(true);
			expect(changes).toHaveBeenCalledTimes(2);
			await afterDebounce();
			expect(collect).toHaveBeenCalledTimes(1);
		});

		it("doesn't mark the run stale after a sleeping note changes", async () => {
			const { store } = setup({ autoLint: false, sleepingFolder: 'Main/Sleeping' });
			await store.lint();
			store.mainNoteChanged('Main/Sleeping/Idea.md');
			expect(store.stale).toBe(false);
		});

		it('clears the stale flag on the next lint', async () => {
			const { store } = setup({ autoLint: false });
			await store.lint();
			store.mainNoteChanged('Main/1-One.md');
			await store.lint();
			expect(store.stale).toBe(false);
		});

		it("doesn't lint after a setting changes before the first lint", async () => {
			const { store, collect } = setup({ autoLint: false });
			store.settingsChanged();
			await afterDebounce();
			expect(collect).not.toHaveBeenCalled();
		});

		it('marks the run stale after a setting changes, without linting', async () => {
			const { store, collect } = setup({ autoLint: false });
			await store.lint();
			store.settingsChanged();
			await afterDebounce();
			expect(collect).toHaveBeenCalledTimes(1);
			expect(store.stale).toBe(true);
		});

		it('leaves the main notes folder missing after a setting changes, without linting', async () => {
			const { store, vault, collect } = setup({ autoLint: false });
			vault.folderExists = false;
			await store.lint();
			vault.folderExists = true;
			store.settingsChanged();
			await afterDebounce();
			expect(collect).toHaveBeenCalledTimes(1);
			expect(store.missingFolder).toBe('Main');
			expect(store.stale).toBe(false);
		});

		it("doesn't tell listeners again when a main note changes on a stale run", async () => {
			const { store, changes } = setup({ autoLint: false });
			await store.lint();
			store.mainNoteChanged('Main/1-One.md');
			changes.mockClear();
			store.mainNoteChanged('Main/1-One.md');
			expect(changes).not.toHaveBeenCalled();
		});

		it('keeps a current run current once Lint automatically is turned off', async () => {
			const { store, settings, collect } = setup();
			await store.lint();
			settings.autoLint = false;
			store.autoLintChanged();
			await afterDebounce();
			expect(collect).toHaveBeenCalledTimes(1);
			expect(store.stale).toBe(false);
		});

		it('cancels a queued re-lint and marks the run stale once Lint automatically is turned off', async () => {
			const { store, settings, collect } = setup();
			await store.lint();
			store.mainNoteChanged('Main/1-One.md');
			settings.autoLint = false;
			store.autoLintChanged();
			await afterDebounce();
			expect(collect).toHaveBeenCalledTimes(1);
			expect(store.stale).toBe(true);
		});
	});

	it('tells listeners when a setting changes', () => {
		const { store, changes } = setup();
		store.settingsChanged();
		expect(changes).toHaveBeenCalledTimes(1);
	});

	it('cancels a pending re-lint when asked to lint', async () => {
		const { store, collect } = setup();
		await store.lint();
		store.mainNoteChanged('Main/1-One.md');
		await store.lint();
		await afterDebounce();
		expect(collect).toHaveBeenCalledTimes(2);
	});

	it('drops a lint that finishes after a newer one started', async () => {
		const { store, vault, held, holdCollects } = setup();
		holdCollects(true);
		const older = store.lint();
		vault.notes = [note('1-One'), note('2-Two')];
		const newer = store.lint();
		await settle();
		held[1]?.();
		await newer;
		held[0]?.();
		await older;
		expect(store.run?.notes).toHaveLength(2);
	});

	it('re-lints after a main note changes while a lint is in flight', async () => {
		const { store, vault, held, holdCollects, collect } = setup();
		await store.lint();
		holdCollects(true);
		const inFlight = store.lint();
		await settle();
		vault.notes = [note('1-One'), note('2-Two')];
		store.mainNoteChanged('Main/2-Two.md');
		holdCollects(false);
		held[0]?.();
		await inFlight;
		expect(store.run?.notes).toHaveLength(1);
		await afterDebounce();
		expect(collect).toHaveBeenCalledTimes(3);
		expect(store.run?.notes).toHaveLength(2);
	});

	it('marks the run stale after a main note changes while a lint is in flight, with Lint automatically off', async () => {
		const { store, held, holdCollects } = setup({ autoLint: false });
		await store.lint();
		holdCollects(true);
		const inFlight = store.lint();
		await settle();
		store.mainNoteChanged('Main/1-One.md');
		held[0]?.();
		await inFlight;
		expect(store.stale).toBe(true);
	});

	it('completes a lint in flight during a setting change and marks its run stale, with Lint automatically off', async () => {
		const { store, held, holdCollects, collect } = setup({ autoLint: false });
		await store.lint();
		holdCollects(true);
		const inFlight = store.lint();
		await settle();
		store.settingsChanged();
		held[0]?.();
		await inFlight;
		await afterDebounce();
		expect(collect).toHaveBeenCalledTimes(2);
		expect(store.run).not.toBeNull();
		expect(store.stale).toBe(true);
	});

	it('stops telling a listener once it unsubscribes', async () => {
		const { store } = setup();
		const listener = vi.fn();
		const stop = store.onChange(listener);
		stop();
		await store.lint();
		expect(listener).not.toHaveBeenCalled();
	});

	it('cancels a pending re-lint when disposed', async () => {
		const { store, collect } = setup();
		await store.lint();
		store.mainNoteChanged('Main/1-One.md');
		store.dispose();
		await afterDebounce();
		expect(collect).toHaveBeenCalledTimes(1);
	});

	it('drops a lint in flight when disposed, even once a later lint starts', async () => {
		const { store, held, holdCollects } = setup();
		holdCollects(true);
		const inFlight = store.lint();
		await settle();
		store.dispose();
		const later = store.lint();
		await settle();
		held[0]?.();
		await inFlight;
		expect(store.run).toBeNull();
		held[1]?.();
		await later;
	});

	it('stops telling listeners when disposed', () => {
		const { store, changes } = setup();
		store.dispose();
		store.settingsChanged({ affectsResults: false });
		expect(changes).not.toHaveBeenCalled();
	});

	it('schedules no re-lint for a setting change after it is disposed', async () => {
		const { store, collect } = setup();
		await store.lint();
		store.dispose();
		store.settingsChanged();
		store.autoLintChanged();
		expect(vi.getTimerCount()).toBe(0);
		await afterDebounce();
		expect(collect).toHaveBeenCalledTimes(1);
	});

	it("drops the first lint when disposed while it's in flight, so a change it missed doesn't re-lint", async () => {
		const { store, held, holdCollects, collect, changes } = setup();
		holdCollects(true);
		const inFlight = store.lint();
		await settle();
		store.mainNoteChanged('Main/1-One.md');
		store.dispose();
		held[0]?.();
		await inFlight;
		await afterDebounce();
		expect(collect).toHaveBeenCalledTimes(1);
		expect(changes).not.toHaveBeenCalled();
	});
});
