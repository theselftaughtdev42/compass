import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LintState } from '../lint/lint-store';
import { memoryFolder } from '../tests/support/index-folder';
import { EMBEDDING_DIMENSION, EmbeddingResult } from './embedding-service';
import { IndexEntry, IndexFiles } from './index-files';
import { AWAIT_NOTE_MS, cosineSimilarity, NoteIndex, NoteIndexState, READ_AGAIN_MS, SAVE_EVERY_MS, SAVE_UPDATES_EVERY_MS, SETTLE_MS } from './note-index';
import { fingerprint } from './note-text';
import { OFFLINE_CHECK_MS, RETRY_AFTER_MS, SLOW_EVERY_MS, SLOW_TRIES } from './pacing';

const KEY = 'pa-made-up';

beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal('window', { setTimeout, clearTimeout });
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
/** Lets everything that isn't waiting on a held request or a timer finish. */
const settle = () => pass(5);

/** A text that starts with a number between 0 and 1 is that similar to one that starts with 1. */
const embedded = (texts: string[]): EmbeddingResult => ({
	ok: true,
	embeddings: texts.map((text) => {
		const similarity = Number.parseFloat(text);
		if (Number.isNaN(similarity)) return Array.from({ length: EMBEDDING_DIMENSION }, () => 0.1);
		// Not of length 1, as cosine similarity doesn't depend on it.
		return Array.from({ length: EMBEDDING_DIMENSION }, (_, i) => [2 * similarity, 2 * Math.sqrt(1 - similarity ** 2)][i] ?? 0);
	}),
});

/** A note index over notes, settings and a fake embedding service the test can change. */
function setup(contents: Record<string, string> = { a: 'A', b: 'B' }, memory = memoryFolder()) {
	const world = { key: KEY as string | null, lint: 'clean' as LintState, scope: 'Main', contents: { ...contents }, unreadable: new Set<string>(), elsewhere: new Set<string>(), others: {} as Record<string, string> };
	const sent: string[][] = [];
	const answers: ((result?: EmbeddingResult) => void)[] = [];
	const service = {
		hold: false,
		result: null as EmbeddingResult | null,
		/** Answers in place of `result`, if it returns one. */
		answer: (() => null) as (texts: string[]) => EmbeddingResult | null,
	};
	/** Every reason the user was told processing stopped. */
	const told: string[] = [];
	const start = () => {
		const index = new NoteIndex({
			key: () => world.key,
			lintState: () => world.lint,
			scope: () => world.scope,
			notes: () => Object.keys(world.contents).map((path) => ({ path, title: '', version: world.contents[path] ?? '' })),
			read: async (path) => (world.unreadable.has(path) ? null : (world.contents[path] ?? null)),
			readOther: async (path) => {
				const content = world.others[path];
				return content === undefined ? null : { title: '', content };
			},
			exists: (path) => path in world.contents || world.elsewhere.has(path),
			embeddings: {
				embed: (texts, key) => {
					expect(key).toBe(world.key);
					sent.push(texts);
					if (!service.hold) return Promise.resolve(service.answer(texts) ?? service.result ?? embedded(texts));
					return new Promise((resolve) => answers.push((result) => resolve(result ?? embedded(texts))));
				},
			},
			files: new IndexFiles(memory.folder),
			onStopped: (reason) => told.push(reason),
		});
		const states: NoteIndexState[] = [];
		index.onStateChange(() => states.push(index.state));
		return { index, states };
	};
	/** Changes the lint state, as the lint store reports it. */
	const lint = async (index: NoteIndex, state: LintState) => {
		world.lint = state;
		index.refresh();
		await settle();
	};
	return { world, sent, told, answers, service, memory, start, lint };
}

const entriesIn = ({ files }: ReturnType<typeof memoryFolder>) =>
	[...files.values()].flatMap((content) => (JSON.parse(content) as { entries: IndexEntry[] }).entries);
const savedNotes = (memory: ReturnType<typeof memoryFolder>) => entriesIn(memory).map(({ note }) => note).sort();

/** Index files holding an entry for each text given, by file name, then note. */
function indexFiles(files: Record<string, [note: string, text: string][]>) {
	const content = (entries: [string, string][]) =>
		JSON.stringify({
			version: 1,
			entries: entries.map(([note, text]) => ({ note, model: 'voyage-4-large', fingerprint: fingerprint(text), embedding: `${text}!` })),
		});
	return Object.fromEntries(Object.entries(files).map(([name, entries]) => [name, content(entries)]));
}

/** Three notes too long to share a request. */
const LONG = { a: 'a'.repeat(20_000), b: 'b'.repeat(20_000), c: 'c'.repeat(20_000) };

describe('NoteIndex', () => {
	it('embeds every note once, telling how far it is, then is ready', async () => {
		const { sent, start } = setup(LONG);
		const { index, states } = start();
		expect(index.state).toEqual({ kind: 'off' });
		index.refresh();
		await settle();
		expect(sent).toEqual([[LONG.a], [LONG.b], [LONG.c]]);
		expect(states).toEqual([
			{ kind: 'starting' },
			{ kind: 'preparing', done: 0, total: 3 },
			{ kind: 'preparing', done: 1, total: 3 },
			{ kind: 'preparing', done: 2, total: 3 },
			{ kind: 'preparing', done: 3, total: 3 },
			{ kind: 'ready', total: 3, waiting: 0 },
		]);
		index.refresh();
		await settle();
		expect(sent).toHaveLength(3);
	});

	it('saves the note, model, fingerprint and embedding, and never the key', async () => {
		const { start, memory } = setup({ a: 'A' });
		start().index.refresh();
		await settle();
		const [content] = memory.files.values();
		expect(JSON.parse(content!)).toEqual({
			version: 1,
			entries: [
				{ note: 'a', model: 'voyage-4-large', fingerprint: expect.any(String) as string, embedding: expect.any(String) as string },
			],
		});
		expect(content).not.toContain(KEY);
	});

	it('puts notes together in requests within the limits', async () => {
		const contents = Object.fromEntries(Array.from({ length: 2500 }, (_, i) => [`n${i}`, `t${i}`]));
		const { sent, start } = setup({ ...contents, long: 'x'.repeat(29_000) });
		const { index } = start();
		index.refresh();
		await vi.waitFor(() => expect(index.state).toEqual({ kind: 'ready', total: 2501, waiting: 0 }));
		expect(sent.flat()).toHaveLength(2501);
		expect(sent.length).toBeLessThan(6);
		for (const texts of sent) {
			expect(texts.length).toBeLessThanOrEqual(1000);
			expect(texts.join('').length).toBeLessThanOrEqual(30_000);
		}
	});

	it('leaves out empty notes, and is ready at once with none', async () => {
		const { sent, start } = setup({ a: '---\nx: 1\n---\n' });
		const { index } = start();
		index.refresh();
		await settle();
		expect(sent).toEqual([]);
		expect(index.state).toEqual({ kind: 'ready', total: 0, waiting: 0 });
	});

	it('carries on after a restart without repeating saved notes', async () => {
		const { sent, service, answers, start } = setup(LONG);
		service.hold = true;
		const before = start().index;
		before.refresh();
		await settle();
		answers[0]!();
		await settle();
		expect(sent).toHaveLength(2);
		await pass(SAVE_EVERY_MS);
		before.dispose();
		answers[1]!();
		service.hold = false;
		const { index, states } = start();
		index.refresh();
		await settle();
		expect(states[1]).toEqual({ kind: 'preparing', done: 1, total: 3 });
		// The second was sent before the restart, but its answer was lost.
		expect(sent.slice(2)).toEqual([[LONG.b], [LONG.c]]);
		expect(index.state).toEqual({ kind: 'ready', total: 3, waiting: 0 });
	});

	it('processes a note again that another model embedded', async () => {
		const { sent, start, memory } = setup({ a: 'A' });
		start().index.refresh();
		await settle();
		for (const [name, content] of memory.files) memory.files.set(name, content.replace('voyage-4-large', 'other'));
		start().index.refresh();
		await settle();
		expect(sent).toEqual([['A'], ['A']]);
	});

	it.each([
		['pending', 'waiting'],
		['has-issues', 'lint-issues'],
		['no-usable-folder', 'no-usable-folder'],
	] as const)('sends nothing while the lint is %s, then starts by itself', async (state, kind) => {
		const { sent, start, lint } = setup();
		const { index } = start();
		await lint(index, state);
		expect(index.state).toEqual({ kind });
		expect(sent).toEqual([]);
		await lint(index, 'clean');
		expect(sent).toEqual([['A', 'B']]);
		expect(index.state).toEqual({ kind: 'ready', total: 2, waiting: 0 });
	});

	it('stops between requests when lint issues appear, keeping what was sent', async () => {
		const { sent, service, answers, start, lint } = setup(LONG);
		service.hold = true;
		const { index } = start();
		index.refresh();
		await settle();
		await lint(index, 'has-issues');
		answers[0]!();
		await settle();
		expect(sent).toHaveLength(1);
		expect(index.state).toEqual({ kind: 'lint-issues' });
		service.hold = false;
		await lint(index, 'clean');
		expect(sent.slice(1)).toEqual([[LONG.b], [LONG.c]]);
	});

	it('looks at the notes again if they change and lint clean while a request is out', async () => {
		const { world, sent, service, answers, start, lint } = setup(LONG);
		service.hold = true;
		const { index } = start();
		index.refresh();
		await settle();
		await lint(index, 'pending');
		world.contents = { a: LONG.a, d: 'D' };
		await lint(index, 'clean');
		service.hold = false;
		answers[0]!();
		await settle();
		expect(sent).toEqual([[LONG.a], ['D']]);
		expect(index.state).toEqual({ kind: 'ready', total: 2, waiting: 0 });
	});

	it('sends a note as it is when its turn comes, and not at all if it is no longer one to send', async () => {
		const { world, sent, service, answers, start } = setup(LONG);
		service.hold = true;
		const { index } = start();
		index.refresh();
		await settle();
		world.contents = { a: LONG.a, c: 'changed' };
		service.hold = false;
		answers[0]!();
		await settle();
		expect(sent).toEqual([[LONG.a], ['changed']]);
		expect(index.state).toEqual({ kind: 'ready', total: 2, waiting: 0 });
	});

	it('stops sending when turned off, and repeats nothing when turned on again', async () => {
		const { world, sent, service, answers, start, memory } = setup(LONG);
		service.hold = true;
		const { index } = start();
		index.refresh();
		await settle();
		world.key = null;
		index.refresh();
		expect(index.state).toEqual({ kind: 'off' });
		answers[0]!();
		await settle();
		expect(sent).toHaveLength(1);
		expect(memory.files.size).toBe(1);
		service.hold = false;
		world.key = KEY;
		index.refresh();
		await settle();
		expect(sent.slice(1)).toEqual([[LONG.b], [LONG.c]]);
	});

	it('stops at once for a rejected key until it is turned off and on, or given another key', async () => {
		const { world, sent, service, start, lint } = setup();
		service.result = { ok: false, reason: 'rejected-key' };
		const { index } = start();
		index.refresh();
		await settle();
		expect(index.state).toEqual({ kind: 'stopped', reason: 'rejected-key' });
		await lint(index, 'pending');
		await lint(index, 'clean');
		expect(sent).toHaveLength(1);
		world.key = 'pa-another';
		index.refresh();
		await settle();
		expect(sent).toHaveLength(2);
		world.key = null;
		index.refresh();
		service.result = null;
		world.key = KEY;
		index.refresh();
		await settle();
		expect(index.state).toEqual({ kind: 'ready', total: 2, waiting: 0 });
	});

	it('ignores the failure of a key that has been replaced', async () => {
		const { world, service, answers, start } = setup();
		service.hold = true;
		const { index } = start();
		index.refresh();
		await settle();
		world.key = 'pa-another';
		index.refresh();
		service.hold = false;
		answers[0]!({ ok: false, reason: 'rejected-key' });
		await settle();
		expect(index.state).toEqual({ kind: 'ready', total: 2, waiting: 0 });
	});

	it('stops when the index files fail', async () => {
		const { sent, start, memory } = setup();
		memory.folder.create = () => Promise.reject(new Error('disk full'));
		const { index } = start();
		index.refresh();
		await settle();
		expect(sent).toHaveLength(1);
		expect(index.state).toEqual({ kind: 'stopped', reason: 'index-files' });
	});

	it('keeps what failed to save, to save it later without sending it again', async () => {
		const { world, sent, start, memory } = setup();
		const working = { ...memory.folder };
		memory.folder.create = () => Promise.reject(new Error('locked'));
		const { index } = start();
		index.refresh();
		await settle();
		expect(savedNotes(memory)).toEqual([]);
		Object.assign(memory.folder, working);
		world.key = null;
		index.refresh();
		world.key = KEY;
		index.refresh();
		await settle();
		expect(sent).toEqual([['A', 'B']]);
		expect(savedNotes(memory)).toEqual(['a', 'b']);
		expect(index.state).toEqual({ kind: 'ready', total: 2, waiting: 0 });
	});

	it('puts less text that takes more tokens in a request, but always at least one note', async () => {
		const contents = { a: '眠'.repeat(6000), b: '夢'.repeat(6000), c: '朝'.repeat(20_000), d: 'd' };
		const { sent, start } = setup(contents);
		start().index.refresh();
		await settle();
		expect(sent).toEqual([[contents.a], [contents.b], [contents.c], [contents.d]]);
	});

	it('gives notes with the same text an entry each', async () => {
		const { start, memory } = setup({ a: 'Same', b: 'Same' });
		start().index.refresh();
		await settle();
		expect(savedNotes(memory)).toEqual(['a', 'b']);
	});

	it('gives a note its own entry, without sending it, when its text is embedded already', async () => {
		const { world, sent, start, memory } = setup({ a: 'Same' });
		start().index.refresh();
		await settle();
		world.contents = { a: 'Same', copy: 'Same' };
		const { index } = start();
		index.refresh();
		await settle();
		expect(sent).toEqual([['Same']]);
		expect(savedNotes(memory)).toEqual(['a', 'copy']);
		expect(index.state).toEqual({ kind: 'ready', total: 2, waiting: 0 });
	});

	it('saves requests together, and at once when held up', async () => {
		const { service, answers, start, lint, memory } = setup({ ...LONG, d: 'd'.repeat(20_000) });
		service.hold = true;
		const { index } = start();
		index.refresh();
		await settle();
		answers[0]!();
		await settle();
		answers[1]!();
		await settle();
		expect(savedNotes(memory)).toEqual([]);
		await pass(SAVE_EVERY_MS);
		expect(savedNotes(memory)).toEqual(['a', 'b']);
		answers[2]!();
		await settle();
		expect(savedNotes(memory)).toEqual(['a', 'b']);
		await lint(index, 'has-issues');
		expect(savedNotes(memory)).toEqual(['a', 'b', 'c']);
	});

	it('saves what it has when disposed', async () => {
		const { service, answers, start, memory } = setup(LONG);
		service.hold = true;
		const { index } = start();
		index.refresh();
		await settle();
		answers[0]!();
		await settle();
		index.dispose();
		await settle();
		expect(savedNotes(memory)).toEqual(['a']);
	});

	it('tells nothing once disposed, and drops an answer that comes later', async () => {
		const { sent, service, answers, start, memory } = setup(LONG);
		service.hold = true;
		const { index, states } = start();
		index.refresh();
		await settle();
		const told = states.length;
		index.dispose();
		answers[0]!();
		index.refresh();
		await settle();
		expect(sent).toHaveLength(1);
		expect(memory.files.size).toBe(0);
		expect(states).toHaveLength(told);
	});
});

describe('NoteIndex, keeping up to date', () => {
	/** A ready index over `contents`, with what was sent so far forgotten. */
	async function ready(contents: Record<string, string>, memory = memoryFolder()) {
		const all = setup(contents, memory);
		const { index, states } = all.start();
		index.refresh();
		await settle();
		all.sent.length = 0;
		const { world } = all;
		return {
			...all,
			index,
			states,
			/** Writes a note, or deletes it, as the vault reports it. */
			write: async (path: string, text: string | null) => {
				if (text === null) delete world.contents[path];
				else world.contents[path] = text;
				index.notesChanged(path);
				await settle();
			},
			/** Changes the index files, as sync would. */
			sync: async (files: Record<string, string>) => {
				memory.files.clear();
				for (const [name, content] of Object.entries(files)) memory.files.set(name, content);
				index.indexFilesChanged();
				await settle();
			},
		};
	}

	it('sends a new or edited note only once it has gone unchanged for a while', async () => {
		const { index, sent, write } = await ready({ a: 'A' });
		await write('a', 'A1');
		expect(index.state).toEqual({ kind: 'ready', total: 0, waiting: 1 });
		await pass(SETTLE_MS - 1000);
		await write('a', 'A2');
		await write('b', 'B');
		await pass(SETTLE_MS - 1000);
		expect(sent).toEqual([]);
		await pass(1000);
		expect(sent.flat().sort()).toEqual(['A2', 'B']);
		expect(index.state).toEqual({ kind: 'ready', total: 2, waiting: 0 });
	});

	it('sends nothing for a changed property', async () => {
		const { index, sent, write } = await ready({ a: '---\nx: 1\n---\nA' });
		await write('a', '---\nx: 2\n---\nA');
		expect(index.state).toEqual({ kind: 'ready', total: 1, waiting: 0 });
		await pass(SETTLE_MS * 2);
		expect(sent).toEqual([]);
	});

	it('leaves a note that is edited while it waits its turn', async () => {
		const { index, sent, service, answers, write } = await ready({});
		service.hold = true;
		await write('a', LONG.a);
		await write('b', LONG.b);
		await pass(SETTLE_MS);
		await write('b', 'B');
		service.hold = false;
		answers[0]!();
		await settle();
		expect(sent).toEqual([[LONG.a]]);
		expect(index.state).toEqual({ kind: 'ready', total: 1, waiting: 1 });
		await pass(SETTLE_MS);
		expect(sent).toEqual([[LONG.a], ['B']]);
	});

	describe('processNow', () => {
		it('sends the latest text of a note that is still settling, and only that note', async () => {
			const { index, sent, write } = await ready({ a: 'A', b: 'B' });
			await write('a', 'A1');
			await write('b', 'B1');
			const asked = index.processNow('a');
			await settle();
			expect(await asked).toBe(true);
			expect(sent).toEqual([['A1']]);
			expect(await index.processNow('a')).toBe(true);
			expect(sent).toHaveLength(1);
		});

		it('takes the note before others that wait their turn', async () => {
			const { sent, service, answers, start } = setup(LONG);
			service.hold = true;
			const { index } = start();
			index.refresh();
			await settle();
			const asked = index.processNow('c');
			answers[0]!();
			await settle();
			answers[1]!();
			expect(await asked).toBe(true);
			expect(sent.slice(0, 2)).toEqual([[LONG.a], [LONG.c]]);
		});

		it('sends the text as it is when asked, not as an earlier pass found it', async () => {
			const { world, index, sent, service, answers, write } = await ready({ a: 'A' });
			service.hold = true;
			await write('a', 'A1');
			const first = index.processNow('a');
			await settle();
			world.contents.a = 'A2';
			index.notesChanged('a');
			const second = index.processNow('a');
			answers[0]!();
			await settle();
			expect(sent).toEqual([['A1'], ['A2']]);
			answers[1]!();
			expect(await Promise.all([first, second])).toEqual([true, true]);
		});

		it('waits for a pending lint, and gives up on lint issues', async () => {
			const { index, sent, lint, write } = await ready({ a: 'A' });
			await lint(index, 'pending');
			await write('a', 'A1');
			const answer = vi.fn();
			void index.processNow('a').then(answer);
			await settle();
			expect(answer).not.toHaveBeenCalled();
			await lint(index, 'clean');
			expect(answer).toHaveBeenCalledWith(true);
			expect(sent).toEqual([['A1']]);
			await lint(index, 'has-issues');
			expect(await index.processNow('a')).toBe(false);
		});

		it('is false for a note with no text, that is gone or fails, and when off or unloaded', async () => {
			const { world, index, service, write } = await ready({ a: 'A', empty: '' });
			expect(await index.processNow('empty')).toBe(false);
			expect(await index.processNow('gone')).toBe(false);
			service.result = { ok: false, reason: 'rejected-key' };
			await write('a', 'A1');
			expect(await index.processNow('a')).toBe(false);
			world.key = null;
			index.refresh();
			expect(await index.processNow('a')).toBe(false);
			index.dispose();
			expect(await index.processNow('a')).toBe(false);
		});
	});

	describe('findSimilar', () => {
		/** The notes found, each with its similarity to two places. */
		const found = async (index: NoteIndex, path: string) => {
			const result = await index.findSimilar(path);
			return result.ok ? result.notes.map((note) => [note.path, Number(note.similarity.toFixed(2))]) : result.reason;
		};

		it('ranks every other note by cosine similarity, sending an outside note only when asked, and once', async () => {
			const { world, index, sent, service } = await ready({ low: '0.2', high: '0.9', mid: '0.6', empty: '' });
			world.others.inbox = '---\nx: y\n---\n1 idea';
			await pass(SETTLE_MS);
			expect(sent).toEqual([]);
			expect(await found(index, 'inbox')).toEqual([['high', 0.9], ['mid', 0.6], ['low', 0.2]]);
			expect(sent).toEqual([['1 idea']]);
			service.result = { ok: false, reason: 'offline' };
			expect(await found(index, 'inbox')).toHaveLength(3);
			expect(sent).toHaveLength(1);
			expect(index.state).toEqual({ kind: 'ready', total: 3, waiting: 0 });
		});

		it('leaves out the note itself, sending nothing for one in the index', async () => {
			const { index, sent } = await ready({ asleep: '1', a: '0.9' });
			expect(await found(index, 'asleep')).toEqual([['a', 0.9]]);
			expect(sent).toEqual([]);
		});

		it('sends the latest text of a note in the index that is still settling', async () => {
			const { index, sent, write } = await ready({ asleep: '0.1', a: '0.9' });
			await write('asleep', '1 now');
			expect(await found(index, 'asleep')).toEqual([['a', 0.9]]);
			expect(sent).toEqual([['1 now']]);
		});

		it('sends nothing when there is no note to compare with', async () => {
			const { world, index, sent } = await ready({});
			world.others.inbox = '1';
			expect(await found(index, 'inbox')).toEqual([]);
			expect(sent).toEqual([]);
		});

		it('compares with the old text of a note that is out of date, and leaves out one with no entry', async () => {
			const { world, index, write } = await ready({ a: '0.9', b: '0.6' });
			world.others.inbox = '1';
			expect(index.outOfDate).toBe(0);
			await write('a', '0.1');
			await write('new', '0.8');
			expect(index.outOfDate).toBe(2);
			expect(await found(index, 'inbox')).toEqual([['a', 0.9], ['b', 0.6]]);
			await pass(SETTLE_MS);
			expect(index.outOfDate).toBe(0);
			expect(await found(index, 'inbox')).toEqual([['new', 0.8], ['b', 0.6], ['a', 0.1]]);
		});

		it('goes by the notes there are once a note has been sent, not when it was asked about', async () => {
			const { world, index, service, answers, write } = await ready({ old: '0.9', gone: '0.8', b: '0.6' });
			world.others.inbox = '1';
			service.hold = true;
			const asked = found(index, 'inbox');
			await settle();
			delete world.contents.old;
			world.contents.moved = '0.9';
			index.notesChanged('moved', 'old');
			await write('gone', null);
			answers[0]!();
			expect(await asked).toEqual([['moved', 0.9], ['b', 0.6]]);
		});

		it('compares a renamed note by its old text until its new one, which its title is part of, is in the index', async () => {
			const { world, index, sent, write } = await ready({ a: '0.9', b: '0.6' });
			world.others.inbox = '1';
			const rename = async (path: string, oldPath: string, text: string) => {
				delete world.contents[oldPath];
				world.contents[path] = text;
				index.noteRenamed(path, oldPath);
				index.notesChanged(path, oldPath);
				await settle();
			};
			await rename('c', 'a', '0.2 new title');
			await rename('d', 'c', '0.3 newer title');
			expect(await found(index, 'inbox')).toEqual([['d', 0.9], ['b', 0.6]]);
			expect(index.outOfDate).toBe(1);
			await pass(SETTLE_MS);
			expect(await found(index, 'inbox')).toEqual([['b', 0.6], ['d', 0.3]]);
			expect(sent).toEqual([['1'], ['0.3 newer title']]);

			// Another note made at the path of one that was renamed and deleted has none of its text.
			await rename('e', 'd', '0.4 newest title');
			await write('e', null);
			await write('e', '0.7');
			expect(await found(index, 'inbox')).toEqual([['b', 0.6]]);
		});

		it('says why it failed, without stopping background processing', async () => {
			const { world, index, service } = await ready({ a: '0.9' });
			world.others.inbox = '1';
			service.result = { ok: false, reason: 'offline' };
			expect(await found(index, 'inbox')).toBe('offline');
			expect(index.state.kind).toBe('ready');
			expect(await found(index, 'gone')).toBe('unreadable');
			service.result = null;
			expect(await found(index, 'inbox')).toEqual([['a', 0.9]]);
		});

		it('sends nothing with lint issues, and is interrupted if they come up meanwhile', async () => {
			const { world, index, sent, service, answers, lint } = await ready({ a: '0.9' });
			world.others.inbox = '1';
			await lint(index, 'has-issues');
			expect(await found(index, 'inbox')).toBe('interrupted');
			expect(sent).toEqual([]);
			await lint(index, 'clean');
			service.hold = true;
			const asked = found(index, 'inbox');
			await settle();
			await lint(index, 'has-issues');
			answers[0]!();
			expect(await asked).toBe('interrupted');
			await lint(index, 'clean');
			expect(await found(index, 'inbox')).toEqual([['a', 0.9]]);
			expect(sent).toHaveLength(1);
		});

		it('sends a note asked about only once if it then becomes a sleeping note', async () => {
			const { world, index, sent, write } = await ready({ a: '0.9' });
			world.others.inbox = '1';
			await found(index, 'inbox');
			await write('asleep', '1');
			await pass(SETTLE_MS);
			expect(index.state).toEqual({ kind: 'ready', total: 2, waiting: 0 });
			expect(sent).toEqual([['1']]);
		});
	});

	it('carries on where it stopped when asked to try again', async () => {
		const { sent, service, start } = setup();
		service.result = { ok: false, reason: 'no-credit' };
		const { index } = start();
		index.refresh();
		await settle();
		expect(index.state).toEqual({ kind: 'stopped', reason: 'no-credit' });
		expect(await index.findSimilar('a')).toEqual({ ok: false, reason: 'no-credit' });
		service.result = null;
		index.tryAgain();
		await settle();
		expect(index.state).toEqual({ kind: 'ready', total: 2, waiting: 0 });
		index.tryAgain();
		await settle();
		expect(sent).toHaveLength(2);
	});

	it('replaces the old entry in the index files, saving changes together', async () => {
		const { memory, write } = await ready({ a: 'A', b: 'B', c: 'C' });
		await write('a', 'A1');
		await write('b', 'B1');
		await pass(SETTLE_MS);
		expect(entriesIn(memory).find(({ note }) => note === 'a')?.fingerprint).toBe(fingerprint('A'));
		await pass(SAVE_UPDATES_EVERY_MS);
		expect(entriesIn(memory).map(({ note, fingerprint: print }) => [note, print])).toEqual([
			['a', fingerprint('A1')],
			['b', fingerprint('B1')],
			['c', fingerprint('C')],
		]);
	});

	it('keeps the entry of a text that was changed and changed back before it was saved', async () => {
		const { memory, sent, write } = await ready({ a: 'A' });
		await write('a', 'A1');
		await pass(SETTLE_MS);
		await write('a', 'A');
		await pass(SAVE_UPDATES_EVERY_MS);
		expect(sent).toEqual([['A1']]);
		expect(entriesIn(memory).map(({ fingerprint: print }) => print)).toEqual([fingerprint('A')]);
	});

	it('gives a renamed note with the same text its entry at once, and removes the old one, sending nothing', async () => {
		const { world, index, sent, memory } = await ready({ a: 'A', b: 'B' });
		world.contents = { 'Sleeping/a': 'A', b: 'B' };
		index.notesChanged('Sleeping/a', 'a');
		await settle();
		expect(index.state).toEqual({ kind: 'ready', total: 2, waiting: 0 });
		await pass(SETTLE_MS + SAVE_UPDATES_EVERY_MS);
		expect(savedNotes(memory)).toEqual(['Sleeping/a', 'b']);
		expect(sent).toEqual([]);
	});

	it('drops a deleted note at once, and its entry from the files once nothing has changed for a while', async () => {
		const { index, memory, write } = await ready({ a: 'A', b: 'B' });
		await write('a', null);
		expect(index.state).toEqual({ kind: 'ready', total: 1, waiting: 0 });
		expect(savedNotes(memory)).toEqual(['a', 'b']);
		await pass(SETTLE_MS);
		expect(savedNotes(memory)).toEqual(['b']);
	});

	it('keeps the entries of notes this device has never had, as another may have them', async () => {
		const memory = memoryFolder(indexFiles({ '1.json': [['a', 'A'], ['afar', 'F']] }));
		const { sent, sync } = await ready({ a: 'A' }, memory);
		await pass(AWAIT_NOTE_MS * 2);
		expect(savedNotes(memory)).toEqual(['a', 'afar']);
		await sync(indexFiles({ '1.json': [['a', 'A'], ['afar', 'F'], ['further', 'G']] }));
		await pass(AWAIT_NOTE_MS * 2);
		expect(savedNotes(memory)).toEqual(['a', 'afar', 'further']);
		expect(sent).toEqual([]);
	});

	it('removes the entry of a note deleted while the feature is off', async () => {
		const { world, index, memory, write } = await ready({ a: 'A', b: 'B' });
		world.key = null;
		index.refresh();
		await write('b', null);
		world.key = KEY;
		index.refresh();
		await pass(SETTLE_MS);
		expect(savedNotes(memory)).toEqual(['a']);
	});

	it.each([
		['before its old entry is removed', 0],
		['after', SETTLE_MS],
	])('keeps the new entry of a deleted note that another device makes again, %s', async (_, wait) => {
		const { memory, write, sync } = await ready({ a: 'A', b: 'B' });
		await write('b', null);
		await pass(wait);
		await sync(indexFiles({ '1.json': [['a', 'A'], ['b', 'B1']] }));
		await pass(AWAIT_NOTE_MS * 2);
		expect(savedNotes(memory)).toEqual(['a', 'b']);
	});

	describe('when sync brings an entry for another text than the note has', () => {
		const printsOf = (memory: ReturnType<typeof memoryFolder>) => entriesIn(memory).map(({ fingerprint: print }) => print);

		it.each([
			['the old text', 'A'],
			['no text yet', ''],
		])('leaves it until the edited note follows, while the note has %s', async (_, text) => {
			const { index, sent, memory, write, sync } = await ready({ a: text });
			await sync(indexFiles({ '1.json': [['a', 'A1']] }));
			await pass(AWAIT_NOTE_MS - 1000);
			expect(printsOf(memory)).toEqual([fingerprint('A1')]);
			await write('a', 'A1');
			expect(index.state).toEqual({ kind: 'ready', total: 1, waiting: 0 });
			await pass(AWAIT_NOTE_MS * 2);
			expect(printsOf(memory)).toEqual([fingerprint('A1')]);
			expect(sent).toEqual([]);
		});

		it('sends nothing at startup until the note has had time to follow', async () => {
			const memory = memoryFolder(indexFiles({ '1.json': [['a', 'A1']] }));
			const { index, sent } = await ready({ a: 'A' }, memory);
			expect(index.state).toEqual({ kind: 'ready', total: 0, waiting: 1 });
			await pass(AWAIT_NOTE_MS - 1000);
			expect(sent).toEqual([]);
			await pass(1000);
			expect(sent).toEqual([['A']]);
			await pass(SAVE_UPDATES_EVERY_MS);
			expect(printsOf(memory)).toEqual([fingerprint('A')]);
		});

		it('puts its own entry back, sending nothing, if the note never follows', async () => {
			const { index, sent, memory, sync } = await ready({ a: 'A' });
			await sync(indexFiles({ '1.json': [['a', 'A1']] }));
			expect(index.state).toEqual({ kind: 'ready', total: 0, waiting: 1 });
			await pass(AWAIT_NOTE_MS + SAVE_UPDATES_EVERY_MS);
			expect(index.state).toEqual({ kind: 'ready', total: 1, waiting: 0 });
			expect(printsOf(memory)).toEqual([fingerprint('A')]);
			expect(sent).toEqual([]);
			expect(vi.getTimerCount()).toBe(0);
		});

		it('waits no longer than usual once the note is edited here', async () => {
			const { sent, write, sync } = await ready({ a: 'A' });
			await sync(indexFiles({ '1.json': [['a', 'A1']] }));
			await write('a', 'A2');
			await pass(SETTLE_MS);
			expect(sent).toEqual([['A2']]);
		});

		it('goes on waiting when only a property changes here', async () => {
			const { memory, write, sync } = await ready({ a: 'A' });
			await sync(indexFiles({ '1.json': [['a', 'A1']] }));
			await write('a', '---\nx: 1\n---\nA');
			await pass(SETTLE_MS + SAVE_UPDATES_EVERY_MS);
			expect(printsOf(memory)).toEqual([fingerprint('A1')]);
		});

		it('processes the note at once when asked', async () => {
			const memory = memoryFolder(indexFiles({ '1.json': [['a', 'A1']] }));
			const { index, sent } = await ready({ a: 'A' }, memory);
			expect(await index.processNow('a')).toBe(true);
			expect(sent).toEqual([['A']]);
		});
	});

	it('keeps the entry of a note that a folder setting leaves out, so that changing it back sends nothing', async () => {
		const { world, index, sent, memory } = await ready({ a: 'A', b: 'B' });
		delete world.contents.b;
		world.elsewhere.add('b');
		world.scope = 'Other';
		index.refresh();
		await pass(SETTLE_MS * 2);
		expect(index.state).toEqual({ kind: 'ready', total: 1, waiting: 0 });
		expect(savedNotes(memory)).toEqual(['a', 'b']);
		world.contents.b = 'B';
		world.scope = 'Main';
		index.refresh();
		await settle();
		expect(index.state).toEqual({ kind: 'ready', total: 2, waiting: 0 });
		expect(sent).toEqual([]);
	});

	it.each([
		['one matches', [['a', 'Old']], [['a', 'A']], 'A'],
		['both match', [['a', 'A']], [['a', 'A']], 'A'],
		['they are in one file', [['a', 'A'], ['a', 'Old'], ['a', 'A']], [], 'A'],
	] as [string, [string, string][], [string, string][], string][])(
		'uses the matching entry of two and removes the other when %s',
		async (_, first, second, text) => {
			const memory = memoryFolder();
			const { index, sent, sync } = await ready({ a: 'A' }, memory);
			await sync(indexFiles({ '1.json': first, '2.json': second }));
			expect(index.state).toEqual({ kind: 'ready', total: 1, waiting: 0 });
			await pass(AWAIT_NOTE_MS);
			expect(entriesIn(memory).map(({ fingerprint: print }) => print)).toEqual([fingerprint(text)]);
			expect(sent).toEqual([]);
		},
	);

	it('makes entries lost from the files again, sending nothing while it still has the embeddings', async () => {
		const { index, sent, memory, sync } = await ready({ a: 'A', b: 'B' });
		await sync(indexFiles({ '1.json': [['a', 'A']] }));
		expect(index.state).toEqual({ kind: 'ready', total: 2, waiting: 0 });
		await pass(SAVE_UPDATES_EVERY_MS);
		expect(savedNotes(memory)).toEqual(['a', 'b']);
		await sync({});
		await pass(SAVE_UPDATES_EVERY_MS);
		expect(savedNotes(memory)).toEqual(['a', 'b']);
		expect(sent).toEqual([]);
	});

	it('sends notes whose entries were lost while Obsidian was closed', async () => {
		const memory = memoryFolder(indexFiles({ '1.json': [['a', 'A']] }));
		const { sent, start } = setup({ a: 'A', b: 'B' }, memory);
		start().index.refresh();
		await settle();
		expect(sent).toEqual([['B']]);
		expect(savedNotes(memory)).toEqual(['a', 'b']);
	});

	it('uses entries that sync brings for a changed note, without sending it', async () => {
		const { index, sent, write, sync } = await ready({ a: 'A' });
		await write('a', 'A1');
		await sync(indexFiles({ '1.json': [['a', 'A1']] }));
		expect(index.state).toEqual({ kind: 'ready', total: 1, waiting: 0 });
		await pass(SETTLE_MS * 2);
		expect(sent).toEqual([]);
	});

	it('leaves an entry that sync brings before its note', async () => {
		const { index, sent, memory, write, sync } = await ready({ a: 'A' });
		await sync(indexFiles({ '1.json': [['a', 'A'], ['b', 'B']] }));
		await pass(SETTLE_MS - 1000);
		expect(savedNotes(memory)).toEqual(['a', 'b']);
		await write('b', 'B');
		expect(index.state).toEqual({ kind: 'ready', total: 2, waiting: 0 });
		await pass(SETTLE_MS * 2);
		expect(savedNotes(memory)).toEqual(['a', 'b']);
		expect(sent).toEqual([]);
	});

	it('uses index files that arrive while notes are being prepared before the next request', async () => {
		const { sent, service, answers, memory, start } = setup(LONG);
		service.hold = true;
		const { index } = start();
		index.refresh();
		await settle();
		for (const [name, content] of Object.entries(indexFiles({ '1.json': [['b', LONG.b]] }))) memory.files.set(name, content);
		index.indexFilesChanged();
		service.hold = false;
		answers[0]!();
		await settle();
		expect(sent).toEqual([[LONG.a], [LONG.c]]);
		expect(index.state).toEqual({ kind: 'ready', total: 3, waiting: 0 });
	});

	it('tries a note that could not be read again, and is not ready until it is processed', async () => {
		const { world, sent, start } = setup();
		world.unreadable.add('b');
		const { index } = start();
		index.refresh();
		await settle();
		expect(sent).toEqual([['A']]);
		expect(index.state).toEqual({ kind: 'preparing', done: 1, total: 2 });
		world.unreadable.clear();
		await pass(READ_AGAIN_MS);
		expect(sent).toEqual([['A'], ['B']]);
		expect(index.state).toEqual({ kind: 'ready', total: 2, waiting: 0 });
	});

	it('remembers changes made while there are lint issues', async () => {
		const { index, sent, lint, write } = await ready({ a: 'A', b: 'B' });
		await lint(index, 'has-issues');
		await write('a', 'A1');
		await write('b', null);
		await pass(SETTLE_MS * 2);
		expect(sent).toEqual([]);
		await lint(index, 'clean');
		expect(sent).toEqual([['A1']]);
		expect(index.state).toEqual({ kind: 'ready', total: 1, waiting: 0 });
	});

	it('gives two notes with the same text an entry each, and keeps one when the other goes', async () => {
		const { sent, memory, write } = await ready({ a: 'Same' });
		await write('b', 'Same');
		await pass(SAVE_UPDATES_EVERY_MS);
		expect(savedNotes(memory)).toEqual(['a', 'b']);
		await write('a', null);
		await pass(SETTLE_MS);
		expect(savedNotes(memory)).toEqual(['b']);
		expect(sent).toEqual([]);
	});

	it('sends a note that has only its title', async () => {
		const { index, sent } = titledSetup();
		index.refresh();
		await settle();
		expect(sent).toEqual([['Title']]);
	});

	it('leaves the files alone while nothing changes', async () => {
		const { memory } = await ready({ a: 'A' });
		const update = vi.spyOn(memory.folder, 'update');
		await pass(SETTLE_MS * 10);
		expect(update).not.toHaveBeenCalled();
		expect(vi.getTimerCount()).toBe(0);
	});
});

/** An index over one empty file with a title. */
function titledSetup() {
	const sent: string[][] = [];
	const index = new NoteIndex({
		key: () => KEY,
		lintState: () => 'clean',
		scope: () => '',
		notes: () => [{ path: 'a', title: 'Title', version: '1' }],
		readOther: async () => null,
		read: async () => '',
		exists: () => true,
		onStopped: () => undefined, embeddings: { embed: async (texts) => (sent.push(texts), embedded(texts)) },
		files: new IndexFiles(memoryFolder().folder),
	});
	return { index, sent };
}

describe('cosineSimilarity', () => {
	it.each([
		['the same direction', [3, 4], [6, 8], 1],
		['the opposite direction', [1, 0], [-2, 0], -1],
		['a right angle', [1, 0], [0, 5], 0],
		['in between', [1, 0], [3, 4], 0.6],
		['no direction', [0, 0], [1, 1], 0],
		['different lengths, as from a damaged file', [1], [1, 1], 0],
	])('compares %s', (_, a, b, expected) => {
		expect(cosineSimilarity(new Float32Array(a), new Float32Array(b))).toBeCloseTo(expected);
	});
});

describe('NoteIndex, when Voyage fails', () => {
	const failure = (reason: 'other' | 'offline' | 'too-many-requests' | 'text-refused' | 'rejected-key' | 'no-credit') =>
		({ ok: false, reason }) as const;
	const begin = async (contents?: Record<string, string>, answer?: (texts: string[]) => EmbeddingResult | null) => {
		const all = setup(contents);
		if (answer) all.service.answer = answer;
		const { index } = all.start();
		index.refresh();
		await settle();
		return { ...all, index };
	};

	it('tries again after each wait, then stops and tells the user once', async () => {
		const { index, sent, told, service } = await begin(undefined, () => failure('other'));
		expect(RETRY_AFTER_MS).toEqual([10_000, 30_000, 60_000, 300_000, 900_000]);
		for (const [i, wait] of RETRY_AFTER_MS.entries()) {
			expect(index.state).toEqual({ kind: 'preparing', done: 0, total: 2, delay: 'failing' });
			await pass(wait - 1000);
			expect(sent).toHaveLength(i + 1);
			expect(told).toEqual([]);
			await pass(1000);
			expect(sent).toHaveLength(i + 2);
		}
		expect(index.state).toEqual({ kind: 'stopped', reason: 'other' });
		expect(told).toEqual(['other']);
		await pass(3_600_000);
		expect(sent).toHaveLength(6);

		// From the first wait again. The user, who asked for this, needn't be told again.
		index.tryAgain();
		await settle();
		expect(index.state.kind).toBe('preparing');
		for (const wait of RETRY_AFTER_MS) await pass(wait);
		expect(index.state.kind).toBe('stopped');
		expect(told).toEqual(['other']);

		service.answer = () => null;
		index.tryAgain();
		await settle();
		expect(index.state).toEqual({ kind: 'ready', total: 2, waiting: 0 });
	});

	it('counts from the start after a success', async () => {
		let failing = true;
		const { index, sent } = await begin(LONG, () => (failing ? failure('other') : null));
		await pass(10_000);
		await pass(29_000);
		expect(sent).toHaveLength(2);
		const answered = sent.length;
		failing = false;
		index.onStateChange(() => {
			const { state } = index;
			if (state.kind === 'preparing' && state.done === 1) failing = true;
		});
		await pass(1000);
		expect(sent).toHaveLength(answered + 2);
		failing = false;
		await pass(10_000);
		expect(index.state).toEqual({ kind: 'ready', total: 3, waiting: 0 });
	});

	it('tries again at once when asked, answering who asked when it works', async () => {
		const { index, sent, service } = await begin(undefined, () => failure('other'));
		const answer = vi.fn();
		void index.processNow('a').then(answer);
		await settle();
		expect(sent).toHaveLength(1);
		service.answer = () => null;
		index.tryAgain();
		await settle();
		expect(sent).toHaveLength(2);
		expect(answer).toHaveBeenCalledWith(true);
	});

	it('does not start early because a note changes, and sends the note as it then is', async () => {
		const { world, index, sent, service } = await begin({ a: 'A' }, () => failure('other'));
		await pass(10_000);
		world.contents.b = 'B';
		index.notesChanged('b');
		await settle();
		expect(sent).toHaveLength(2);
		service.answer = () => null;
		await pass(SETTLE_MS);
		expect(sent.slice(2).flat().sort()).toEqual(['A', 'B']);
	});

	it('remembers changes made while stopped', async () => {
		const { world, index, sent, service } = await begin({ a: 'A' }, () => failure('no-credit'));
		world.contents = { a: 'A1', b: 'B' };
		index.notesChanged('a', 'b');
		await pass(SETTLE_MS);
		expect(sent).toHaveLength(1);
		service.answer = () => null;
		index.tryAgain();
		await settle();
		expect(sent.slice(1)).toEqual([['A1', 'B']]);
	});

	it.each(['rejected-key', 'no-credit'] as const)('stops at once for %s, telling the user once for each key', async (reason) => {
		const { world, index, sent, told } = await begin(undefined, () => failure(reason));
		expect(index.state).toEqual({ kind: 'stopped', reason });
		await pass(3_600_000);
		expect(sent).toHaveLength(1);
		index.tryAgain();
		await settle();
		expect(sent).toHaveLength(2);
		expect(told).toEqual([reason]);
		world.key = 'pa-another';
		index.refresh();
		await settle();
		expect(told).toEqual([reason, reason]);
	});

	it('waits while offline however long it takes, and carries on when back', async () => {
		const { index, sent, told, service } = await begin(undefined, () => failure('offline'));
		expect(index.state).toEqual({ kind: 'offline' });
		await pass(OFFLINE_CHECK_MS * 30);
		expect(sent.length).toBeGreaterThan(20);
		expect(index.state).toEqual({ kind: 'offline' });
		expect(told).toEqual([]);
		service.answer = () => null;
		index.backOnline();
		await settle();
		expect(index.state).toEqual({ kind: 'ready', total: 2, waiting: 0 });
		const count = sent.length;
		index.backOnline();
		await settle();
		expect(sent).toHaveLength(count);
	});

	it('carries on by itself if the device never says it is back online', async () => {
		const { index, service } = await begin(undefined, () => failure('offline'));
		service.answer = () => null;
		await pass(OFFLINE_CHECK_MS);
		expect(index.state.kind).toBe('ready');
	});

	it('uses no retries while offline', async () => {
		const { index, service } = await begin(undefined, () => failure('other'));
		service.answer = () => failure('offline');
		await pass(10_000 + OFFLINE_CHECK_MS * 10);
		service.answer = () => failure('other');
		await pass(OFFLINE_CHECK_MS);
		for (const wait of RETRY_AFTER_MS.slice(1, 4)) await pass(wait);
		expect(index.state.kind).toBe('preparing');
	});

	describe('with too many requests', () => {
		it('keeps requests a minute apart from then on, and finishes', async () => {
			let last = -Infinity;
			const { index, sent, told } = await begin(LONG, () => {
				const tooSoon = Date.now() - last < 60_000;
				last = Date.now();
				return tooSoon ? failure('too-many-requests') : null;
			});
			expect(sent).toHaveLength(2);
			expect(index.state).toEqual({ kind: 'preparing', done: 1, total: 3, delay: 'slowed' });
			await pass(SLOW_EVERY_MS);
			expect(sent).toHaveLength(3);
			await pass(SLOW_EVERY_MS);
			expect(sent).toHaveLength(4);
			expect(index.state).toEqual({ kind: 'ready', total: 3, waiting: 0 });
			expect(told).toEqual([]);
		});

		it('fails only after five tries a minute apart, which trying again does not hurry', async () => {
			const { index, sent, told } = await begin(undefined, () => failure('too-many-requests'));
			index.tryAgain();
			await settle();
			expect(sent).toHaveLength(1);
			await pass(SLOW_EVERY_MS * (SLOW_TRIES - 2));
			expect(index.state).toMatchObject({ delay: 'slowed' });
			await pass(SLOW_EVERY_MS);
			expect(sent).toHaveLength(SLOW_TRIES);
			expect(index.state).toMatchObject({ delay: 'failing' });
			// Not the 10 seconds after another failure.
			await pass(SLOW_EVERY_MS - 1000);
			expect(sent).toHaveLength(SLOW_TRIES);
			await pass(2 * 3_600_000);
			expect(index.state).toEqual({ kind: 'stopped', reason: 'too-many-requests' });
			expect(sent).toHaveLength(SLOW_TRIES * 6);
			expect(told).toEqual(['too-many-requests']);
		});

		it('keeps requests a minute apart after another failure too, and after stopping', async () => {
			const times: number[] = [];
			const { index, service } = await begin(undefined, () => {
				times.push(Date.now());
				return failure(times.length === 1 ? 'too-many-requests' : 'other');
			});
			while (index.state.kind !== 'stopped') await pass(SLOW_EVERY_MS);
			service.answer = () => {
				times.push(Date.now());
				return null;
			};
			index.tryAgain();
			await pass(SLOW_EVERY_MS);
			const gaps = times.slice(1).map((time, i) => time - times[i]!);
			expect(gaps).toEqual([60_000, 60_000, 60_000, 60_000, 300_000, 900_000, 60_000]);
			expect(index.state.kind).toBe('ready');
		});

		it('sends less at a time if text that should fit does not', async () => {
			const contents = Object.fromEntries(['a', 'b', 'c'].map((name) => [name, name.repeat(9000)]));
			const { index, sent } = await begin(contents, (texts) =>
				texts.join('').length > 10_000 ? failure('too-many-requests') : null,
			);
			await pass(SLOW_EVERY_MS * 4);
			expect(sent.map((texts) => texts.length)).toEqual([3, 3, 1, 1, 1]);
			expect(index.state).toEqual({ kind: 'ready', total: 3, waiting: 0 });
		});

		it('leaves out notes that never fit, after the rest, and says so to who asks about one', async () => {
			const long = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`long${i}`, `${i}${'眠'.repeat(10_000)}`]));
			const { world, index, sent, told, service } = await begin({ ...long, a: 'A', b: 'B' }, (texts) =>
				texts.join('').length > 5000 ? failure('too-many-requests') : null,
			);
			await pass(SLOW_EVERY_MS);
			expect(sent[1]).toEqual(['A', 'B']);
			await pass(SLOW_EVERY_MS * 16);
			expect(index.state).toEqual({ kind: 'ready', total: 2, waiting: 0 });
			expect(index.skipped).toHaveLength(8);
			expect(index.skipped[0]).toEqual({ path: 'long0', reason: 'too-long' });
			expect(index.outOfDate).toBe(0);
			expect(told).toEqual([]);

			const count = sent.length;
			world.others.long0 = long.long0!;
			expect(await index.findSimilar('long0')).toEqual({ ok: false, reason: 'too-long' });
			// Tried once more, as the user may have added a payment card since, then left out again.
			expect(sent).toHaveLength(count + 1);
			expect(index.skipped).toHaveLength(8);
			await pass(3_600_000);
			expect(sent).toHaveLength(count + 1);
			world.others.inbox = '夢'.repeat(10_000);
			expect(await index.findSimilar('inbox')).toEqual({ ok: false, reason: 'too-long' });

			service.answer = () => null;
			index.trySkippedAgain();
			await settle();
			expect(index.skipped).toEqual([]);
			expect(index.state).toEqual({ kind: 'ready', total: 10, waiting: 0 });
		});

		it('sends a long note that was only refused because of an earlier request', async () => {
			let refuse = true;
			const { index } = await begin({ a: '眠'.repeat(9000) }, () => (refuse ? failure('too-many-requests') : null));
			refuse = false;
			await pass(SLOW_EVERY_MS);
			expect(index.skipped).toEqual([]);
			expect(index.state).toEqual({ kind: 'ready', total: 1, waiting: 0 });
		});
	});

	describe('with a refused note', () => {
		const refusing = (texts: string[]) => (texts.some((text) => text.startsWith('bad')) ? failure('text-refused') : null);

		it('finds it among those sent with it, names it, and carries on with the rest', async () => {
			const contents = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`n${i}`, i === 37 || i === 80 ? `bad${i}` : `t${i}`]));
			const { index, sent, told } = await begin(contents, refusing);
			expect(index.skipped).toEqual([
				{ path: 'n37', reason: 'text-refused' },
				{ path: 'n80', reason: 'text-refused' },
			]);
			expect(index.state).toEqual({ kind: 'ready', total: 98, waiting: 0 });
			expect(sent.length).toBeLessThan(40);
			expect(told).toEqual([]);
			index.refresh();
			await pass(3_600_000);
			expect(sent.length).toBeLessThan(40);
		});

		it('sends it again once its text changes, or it is to be tried again', async () => {
			const { world, index, sent, service } = await begin({ a: 'A', b: 'bad', c: 'bad too' }, refusing);
			expect(index.skipped.map(({ path }) => path)).toEqual(['b', 'c']);
			world.contents.b = 'good';
			index.notesChanged('b');
			await pass(SETTLE_MS);
			expect(sent.at(-1)).toEqual(['good']);
			expect(index.skipped.map(({ path }) => path)).toEqual(['c']);
			service.answer = () => null;
			index.trySkippedAgain();
			await settle();
			expect(sent.at(-1)).toEqual(['bad too']);
			expect(index.state).toEqual({ kind: 'ready', total: 3, waiting: 0 });
		});

		it('sends it again when someone asks about it', async () => {
			const { world, index, service } = await begin({ a: 'A', b: 'bad' }, refusing);
			world.others.b = 'bad';
			expect(await index.findSimilar('b')).toEqual({ ok: false, reason: 'text-refused' });
			service.answer = () => null;
			expect(await index.findSimilar('b')).toMatchObject({ ok: true, notes: [{ path: 'a' }] });
			expect(index.skipped).toEqual([]);
		});

		it('goes on after it had stopped, when it is to be tried again', async () => {
			const { world, index, service } = await begin({ a: 'A', b: 'bad' }, refusing);
			service.answer = () => failure('rejected-key');
			world.contents.a = 'A2';
			index.notesChanged('a');
			await pass(SETTLE_MS);
			expect(index.state.kind).toBe('stopped');
			expect(index.skipped).toHaveLength(1);
			service.answer = () => null;
			index.trySkippedAgain();
			await settle();
			expect(index.skipped).toEqual([]);
			expect(index.state).toEqual({ kind: 'ready', total: 2, waiting: 0 });
		});

		it('takes refusing everything as a failure, rather than send every note alone', async () => {
			const contents = Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`n${i}`, `bad${i}`]));
			const { index, sent, told } = await begin(contents, refusing);
			expect(index.state).toMatchObject({ delay: 'failing' });
			await pass(3_600_000);
			expect(index.state).toEqual({ kind: 'stopped', reason: 'text-refused' });
			expect(told).toEqual(['text-refused']);
			expect(sent.length).toBeLessThan(400);
		});

		it('still removes the entry of a deleted note', async () => {
			const { world, index, memory } = await begin({ a: 'A', b: 'bad', c: 'C' }, refusing);
			delete world.contents.a;
			index.notesChanged('a');
			await pass(SETTLE_MS * 2);
			expect(savedNotes(memory)).toEqual(['c']);
		});
	});
});
