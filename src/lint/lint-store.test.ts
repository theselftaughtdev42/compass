import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CompassNoteInput } from '../compass-rules/lint';
import { DEFAULT_LINT_OPTIONS } from 'dotted-folgezettel';
import { NoteFolders } from '../utils/folder-path';
import { AUTO_LINT_MS, INDEX_WAIT_MS, LintSettings, LintStore } from './lint-store';

function note(basename: string): CompassNoteInput {
	return { path: `Main/${basename}.md`, basename, previous: undefined, heading: null };
}

/** A store over a fake vault whose main notes, folder and settings each test can change. */
function setup(overrides: Partial<LintSettings> = {}) {
	const settings: LintSettings = {
		mainNotesFolder: 'Main',
		sleepingFolder: '',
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
	const states = vi.fn();
	store.onStateChange(states);
	/** Reports the layout ready and lets the first lint finish. */
	const ready = async () => {
		store.layoutReady();
		await settle();
	};
	/** Reports a main note change and lets the re-lint finish. */
	const relint = async () => {
		store.pathsChanged('Main/1-One.md');
		await afterDebounce();
	};
	return {
		ready,
		relint,
		store,
		settings,
		vault,
		collect,
		changes,
		states,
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
	});

	it('lints the main notes folder once the workspace layout is ready, and tells listeners', async () => {
		const { store, changes, ready } = setup();
		await ready();
		expect(store.run?.notes.map((n) => n.basename)).toEqual(['1-One']);
		expect(store.run?.mainNotesFolder).toBe('Main');
		expect(changes).toHaveBeenCalledTimes(1);
	});

	it('finds lint issues', async () => {
		const { store, vault, ready } = setup();
		vault.notes = [note('1-One'), note('1-Again')];
		await ready();
		expect(store.run?.issues.map((i) => i.kind)).toContain('duplicate-id');
	});

	it.each([
		['the folder itself', 'Main', 'Main'],
		['a folder above it', 'Zettel/Main', 'Zettel'],
	])('notices the main notes folder going and coming back by a change to %s', async (_, mainNotesFolder, path) => {
		const { store, vault, ready } = setup({ mainNotesFolder });
		await ready();
		vault.folderExists = false;
		store.pathsChanged(path);
		await afterDebounce();
		expect(store.missingFolder).toBe(mainNotesFolder);
		expect(store.run).toBeNull();

		vault.folderExists = true;
		vault.notes = [];
		store.pathsChanged(path);
		await afterDebounce();
		expect(store.missingFolder).toBeNull();
		expect(store.run?.notes).toEqual([]);
	});

	it('keeps the last run until the next lint finishes', async () => {
		const { store, vault, ready } = setup();
		await ready();
		const first = store.run;
		vault.notes = [];
		store.pathsChanged('Main/1-One.md');
		expect(store.run).toBe(first);
	});

	it('reads nothing and keeps no run with no main notes folder set', async () => {
		const { store, settings, collect, ready } = setup();
		await ready();
		settings.mainNotesFolder = '';
		store.settingsChanged();
		await afterDebounce();
		expect(store.folderIsSet).toBe(false);
		expect(collect).toHaveBeenCalledTimes(1);
		expect(store.run).toBeNull();
		expect(store.missingFolder).toBeNull();
	});

	it("doesn't lint on a change before the first lint", async () => {
		const { store, collect } = setup();
		store.pathsChanged('Main/1-One.md');
		await afterDebounce();
		expect(collect).not.toHaveBeenCalled();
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

	it('tells listeners when a setting changes', () => {
		const { store, changes } = setup();
		store.settingsChanged();
		expect(changes).toHaveBeenCalledTimes(1);
	});

	it('picks up a main note change made while the first lint is in flight', async () => {
		const { store, vault, held, holdCollects, collect, ready } = setup();
		holdCollects(true);
		await ready();
		vault.notes = [note('1-One'), note('2-Two')];
		store.pathsChanged('Main/2-Two.md');
		holdCollects(false);
		held[0]?.();
		await settle();
		await afterDebounce();
		expect(collect).toHaveBeenCalledTimes(2);
		expect(store.run?.notes).toHaveLength(2);
	});

	it('re-lints after a main note changes while a re-lint is in flight', async () => {
		const { store, vault, held, holdCollects, collect, ready, relint } = setup();
		await ready();
		holdCollects(true);
		await relint();
		vault.notes = [note('1-One'), note('2-Two')];
		store.pathsChanged('Main/2-Two.md');
		holdCollects(false);
		held[0]?.();
		await afterDebounce();
		expect(collect).toHaveBeenCalledTimes(3);
		expect(store.run?.notes).toHaveLength(2);
	});

	it('re-lints once after a burst of main note changes', async () => {
		const { store, vault, collect, ready } = setup();
		await ready();
		vault.notes = [note('1-One'), note('2-Two')];
		store.pathsChanged('Main/1-One.md');
		await vi.advanceTimersByTimeAsync(AUTO_LINT_MS / 2);
		store.pathsChanged('Main/2-Two.md');
		await vi.advanceTimersByTimeAsync(AUTO_LINT_MS / 2);
		expect(collect).toHaveBeenCalledTimes(1);
		await afterDebounce();
		expect(collect).toHaveBeenCalledTimes(2);
		expect(store.run?.notes).toHaveLength(2);
	});

	it('ignores changes outside the main notes folder', async () => {
		const { store, collect, ready } = setup();
		await ready();
		store.pathsChanged('Inbox/idea.md');
		store.pathsChanged('Main/picture.png');
		store.pathsChanged('Inbox', 'Main2');
		await afterDebounce();
		expect(collect).toHaveBeenCalledTimes(1);
	});

	it('ignores changes to sleeping notes, even inside the main notes folder', async () => {
		const { store, collect, ready } = setup({ sleepingFolder: 'Main/Sleeping' });
		await ready();
		store.pathsChanged('Main/Sleeping/Idea.md');
		store.pathsChanged('Main/Sleeping/Sub/Idea.md', 'Main/Sleeping/Idea.md');
		await afterDebounce();
		expect(collect).toHaveBeenCalledTimes(1);
		expect(collect).toHaveBeenCalledWith({ mainNotesFolder: 'Main', sleepingFolder: 'Main/Sleeping' });
	});

	it.each([
		['into', 'Main/Sleeping/Idea.md', 'Main/Inbox/Idea.md'],
		['out of', 'Main/1-One.md', 'Main/Sleeping/Idea.md'],
	])('counts a move %s the Sleeping folder', async (_, path, oldPath) => {
		const { store, collect, ready } = setup({ sleepingFolder: 'Main/Sleeping' });
		await ready();
		store.pathsChanged(path, oldPath);
		await afterDebounce();
		expect(collect).toHaveBeenCalledTimes(2);
	});

	it('counts a rename into or out of the main notes folder', async () => {
		const { store, collect, ready } = setup();
		await ready();
		store.pathsChanged('Inbox/1-One.md', 'Main/1-One.md');
		await afterDebounce();
		expect(collect).toHaveBeenCalledTimes(2);
	});

	it('re-lints after a setting changes', async () => {
		const { store, collect, ready } = setup();
		await ready();
		store.settingsChanged();
		await afterDebounce();
		expect(collect).toHaveBeenCalledTimes(2);
	});

	it.each(['setting', 'main note'])('re-lints after a %s changes while the main notes folder is missing', async (what) => {
		const { store, vault, collect, ready } = setup();
		vault.folderExists = false;
		await ready();
		expect(store.missingFolder).toBe('Main');
		vault.folderExists = true;
		if (what === 'setting') store.settingsChanged();
		else store.pathsChanged('Main/1-One.md');
		await afterDebounce();
		expect(collect).toHaveBeenCalledTimes(2);
		expect(store.missingFolder).toBeNull();
		expect(store.run).not.toBeNull();
	});

	it('drops a lint in flight once a setting change queues a re-lint', async () => {
		const { store, held, holdCollects, ready } = setup();
		holdCollects(true);
		await ready();
		store.settingsChanged();
		await afterDebounce();
		held[0]?.();
		await settle();
		expect(store.run).toBeNull();
		held[1]?.();
		await settle();
		expect(store.run).not.toBeNull();
	});

	it('cancels a pending re-lint when the layout is ready', async () => {
		const { store, collect, ready } = setup();
		store.settingsChanged();
		await ready();
		await afterDebounce();
		expect(collect).toHaveBeenCalledTimes(1);
	});

	it('stops telling a listener once it unsubscribes', async () => {
		const { store, ready } = setup();
		const listener = vi.fn();
		const stop = store.onChange(listener);
		stop();
		await ready();
		expect(listener).not.toHaveBeenCalled();
	});

	it('cancels a pending re-lint when disposed', async () => {
		const { store, collect, ready } = setup();
		await ready();
		store.pathsChanged('Main/1-One.md');
		store.dispose();
		await afterDebounce();
		expect(collect).toHaveBeenCalledTimes(1);
	});

	it('drops a lint in flight when disposed', async () => {
		const { store, held, holdCollects, ready } = setup();
		holdCollects(true);
		await ready();
		store.dispose();
		held[0]?.();
		await settle();
		expect(store.run).toBeNull();
	});

	it('stops telling listeners when disposed', () => {
		const { store, changes } = setup();
		store.dispose();
		store.settingsChanged({ affectsResults: false });
		expect(changes).not.toHaveBeenCalled();
	});

	it('schedules no re-lint for a setting change after it is disposed', async () => {
		const { store, collect, ready } = setup();
		await ready();
		store.dispose();
		store.settingsChanged();
		expect(vi.getTimerCount()).toBe(0);
		await afterDebounce();
		expect(collect).toHaveBeenCalledTimes(1);
	});

	it("drops the first lint when disposed while it's in flight, so a change it missed doesn't re-lint", async () => {
		const { store, held, holdCollects, collect, changes, ready } = setup();
		holdCollects(true);
		await ready();
		store.pathsChanged('Main/1-One.md');
		store.dispose();
		held[0]?.();
		await afterDebounce();
		expect(collect).toHaveBeenCalledTimes(1);
		expect(changes).not.toHaveBeenCalled();
	});

	describe('state', () => {
		it('is pending until the first lint finishes, then clean', async () => {
			const { store, held, holdCollects, ready } = setup();
			expect(store.state).toBe('pending');
			holdCollects(true);
			await ready();
			expect(store.state).toBe('pending');
			held[0]?.();
			await settle();
			expect(store.state).toBe('clean');
		});

		it('says the notes have issues', async () => {
			const { store, vault, ready } = setup();
			vault.notes = [note('1-One'), note('1-Again')];
			await ready();
			expect(store.state).toBe('has-issues');
		});

		it.each([
			['a main note', 'Zettel/Main/1-One.md'],
			['a note in a subfolder', 'Zettel/Main/Sub/Idea.md'],
			['the main notes folder', 'Zettel/Main'],
			['a folder above it', 'Zettel'],
		])('is pending from a change to %s until the re-lint finishes, and tells state listeners', async (_, path) => {
			const { store, changes, states, ready } = setup({ mainNotesFolder: 'Zettel/Main' });
			await ready();
			changes.mockClear();
			states.mockClear();
			store.pathsChanged(path);
			expect(store.state).toBe('pending');
			expect(states).toHaveBeenCalledTimes(1);
			// Surfaces showing the run have nothing new to show yet.
			expect(changes).not.toHaveBeenCalled();
			await afterDebounce();
			expect(store.state).toBe('clean');
			expect(states).toHaveBeenCalledTimes(2);
			expect(changes).toHaveBeenCalledTimes(1);
		});

		it('tells state listeners it is pending once for a burst of changes', async () => {
			const { store, states, ready } = setup();
			await ready();
			states.mockClear();
			store.pathsChanged('Main/1-One.md');
			store.pathsChanged('Main/2-Two.md');
			expect(states).toHaveBeenCalledTimes(1);
		});

		it('is pending from a setting change the lint reads until the re-lint finishes', async () => {
			const { store, ready } = setup();
			await ready();
			const seen: string[] = [];
			store.onStateChange(() => seen.push(store.state));
			store.settingsChanged();
			await afterDebounce();
			expect(seen).toEqual(['pending', 'clean']);
		});

		it('stops telling a state listener once it unsubscribes, or the store is disposed', async () => {
			const { store, states, ready } = setup();
			const listener = vi.fn();
			store.onStateChange(listener)();
			await ready();
			expect(listener).not.toHaveBeenCalled();
			states.mockClear();
			store.dispose();
			store.pathsChanged('Main/1-One.md');
			expect(states).not.toHaveBeenCalled();
		});

		it('stays pending after a change during a lint until the follow-up lint finishes', async () => {
			const { store, held, holdCollects, ready } = setup();
			holdCollects(true);
			await ready();
			store.pathsChanged('Main/1-One.md');
			held[0]?.();
			await settle();
			expect(store.run).not.toBeNull();
			expect(store.state).toBe('pending');
			await afterDebounce();
			held[1]?.();
			await settle();
			expect(store.state).toBe('clean');
		});

		it("isn't made pending by changing a sleeping note or a setting the lint doesn't read", async () => {
			const { store, ready } = setup({ sleepingFolder: 'Main/Sleeping' });
			await ready();
			store.pathsChanged('Main/Sleeping/Idea.md');
			store.settingsChanged({ affectsResults: false });
			expect(store.state).toBe('clean');
		});

		it.each([
			['set', { mainNotesFolder: '' }, true],
			['there', {}, false],
		])("says there is no usable folder when the main notes folder isn't %s", async (_, overrides, folderExists) => {
			const { store, vault, ready } = setup(overrides);
			vault.folderExists = folderExists;
			await ready();
			expect(store.state).toBe('no-usable-folder');
		});

		it('is pending from a write to a main note, without linting or redrawing until it is re-indexed', async () => {
			const { store, collect, changes, states, ready } = setup();
			await ready();
			changes.mockClear();
			states.mockClear();
			store.fileWritten('Main/1-One.md');
			expect(store.state).toBe('pending');
			expect(states).toHaveBeenCalledTimes(1);
			await afterDebounce();
			expect(collect).toHaveBeenCalledTimes(1);
			expect(changes).not.toHaveBeenCalled();
			store.pathsChanged('Main/1-One.md');
			await afterDebounce();
			expect(store.state).toBe('clean');
			expect(collect).toHaveBeenCalledTimes(2);
			expect(states).toHaveBeenCalledTimes(2);
		});

		it('gives up waiting for a re-index that never comes', async () => {
			const { store, collect, changes, states, ready } = setup();
			await ready();
			changes.mockClear();
			states.mockClear();
			store.fileWritten('Main/1-One.md');
			await vi.advanceTimersByTimeAsync(INDEX_WAIT_MS - 1);
			store.fileWritten('Main/1-One.md');
			await vi.advanceTimersByTimeAsync(INDEX_WAIT_MS - 1);
			expect(store.state).toBe('pending');
			await vi.advanceTimersByTimeAsync(1);
			expect(store.state).toBe('clean');
			expect(states).toHaveBeenCalledTimes(2);
			expect(changes).not.toHaveBeenCalled();
			expect(collect).toHaveBeenCalledTimes(1);
		});

		it("stays pending when a lint finishes before a written note is re-indexed", async () => {
			const { store, ready } = setup();
			await ready();
			store.pathsChanged('Main/2-Two.md');
			store.fileWritten('Main/1-One.md');
			await afterDebounce();
			expect(store.state).toBe('pending');
			store.pathsChanged('Main/1-One.md');
			await afterDebounce();
			expect(store.state).toBe('clean');
		});

		it('waits for every written note to be re-indexed', async () => {
			const { store, ready } = setup();
			await ready();
			store.fileWritten('Main/1-One.md');
			store.fileWritten('Main/2-Two.md');
			store.pathsChanged('Main/1-One.md');
			await afterDebounce();
			expect(store.state).toBe('pending');
		});

		it.each([
			['a main note', 'Main/1-Old.md'],
			['a sleeping note', 'Main/Sleeping/Idea.md'],
			['a note outside the main notes folder', 'Inbox/Idea.md'],
		])('stays pending when %s is written, then renamed into place before it is re-indexed', async (_, oldPath) => {
			const { store, ready } = setup({ sleepingFolder: 'Main/Sleeping' });
			await ready();
			store.fileWritten(oldPath);
			store.pathRenamed('Main/1-One.md', oldPath);
			await afterDebounce();
			expect(store.state).toBe('pending');
			store.pathsChanged('Main/1-One.md');
			await afterDebounce();
			expect(store.state).toBe('clean');
		});

		it('re-lints after a rename, waiting for no re-index if the note was not written', async () => {
			const { store, collect, ready } = setup();
			await ready();
			store.pathRenamed('Main/1-One.md', 'Main/1-Old.md');
			expect(store.state).toBe('pending');
			await afterDebounce();
			expect(store.state).toBe('clean');
			expect(collect).toHaveBeenCalledTimes(2);
		});

		it("isn't made pending by writing a sleeping note, or any note once disposed", async () => {
			const { store, ready } = setup({ sleepingFolder: 'Main/Sleeping' });
			await ready();
			store.fileWritten('Main/Sleeping/Idea.md');
			expect(store.state).toBe('clean');
			store.dispose();
			store.fileWritten('Main/1-One.md');
			expect(vi.getTimerCount()).toBe(0);
		});

		it('leaves no timers when disposed while waiting for a re-index', async () => {
			const { store, ready } = setup();
			await ready();
			store.fileWritten('Main/1-One.md');
			store.dispose();
			expect(vi.getTimerCount()).toBe(0);
		});
	});
});
