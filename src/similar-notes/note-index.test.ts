import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LintState } from '../lint/lint-store';
import { memoryFolder } from '../tests/support/index-folder';
import { EMBEDDING_DIMENSION, EmbeddingResult } from './embedding-service';
import { IndexFiles } from './index-files';
import { NoteIndex, NoteIndexState, SAVE_EVERY_MS } from './note-index';

const KEY = 'pa-made-up';

/** Runs the timer that saves, as if its time had come. */
let saveNow: (() => void) | null = null;

beforeEach(() => {
	vi.stubGlobal('window', {
		setTimeout: (cb: () => void, ms: number) => {
			expect(ms).toBe(SAVE_EVERY_MS);
			saveNow = cb;
			return 1;
		},
		clearTimeout: () => (saveNow = null),
	});
});

afterEach(() => void vi.unstubAllGlobals());

/** Lets everything that isn't waiting on a held request finish. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

const embedded = (texts: string[]): EmbeddingResult => ({
	ok: true,
	embeddings: texts.map(() => Array.from({ length: EMBEDDING_DIMENSION }, () => 0.1)),
});

/** A note index over notes, settings and a fake embedding service the test can change. */
function setup(contents: Record<string, string> = { a: 'A', b: 'B' }, memory = memoryFolder()) {
	const world = { key: KEY as string | null, lint: 'clean' as LintState, scope: 'Main', contents: { ...contents }, version: 1 };
	const sent: string[][] = [];
	const answers: ((result?: EmbeddingResult) => void)[] = [];
	const service = { hold: false, result: null as EmbeddingResult | null };
	const start = () => {
		const index = new NoteIndex({
			key: () => world.key,
			lintState: () => world.lint,
			scope: () => world.scope,
			notes: () => Object.keys(world.contents).map((path) => ({ path, title: '', version: String(world.version) })),
			read: async (path) => world.contents[path] ?? null,
			embeddings: {
				embed: (texts, key) => {
					expect(key).toBe(world.key);
					sent.push(texts);
					if (!service.hold) return Promise.resolve(service.result ?? embedded(texts));
					return new Promise((resolve) => answers.push((result) => resolve(result ?? embedded(texts))));
				},
			},
			files: new IndexFiles(memory.folder),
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
	return { world, sent, answers, service, memory, start, lint };
}

const savedNotes = ({ files }: ReturnType<typeof memoryFolder>) =>
	[...files.values()]
		.flatMap((content) => (JSON.parse(content) as { entries: { note: string }[] }).entries.map(({ note }) => note))
		.sort();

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
			{ kind: 'ready', total: 3 },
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
		await vi.waitFor(() => expect(index.state).toEqual({ kind: 'ready', total: 2501 }));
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
		expect(index.state).toEqual({ kind: 'ready', total: 0 });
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
		saveNow!();
		await settle();
		before.dispose();
		answers[1]!();
		service.hold = false;
		const { index, states } = start();
		index.refresh();
		await settle();
		expect(states[1]).toEqual({ kind: 'preparing', done: 1, total: 3 });
		// The second was sent before the restart, but its answer was lost.
		expect(sent.slice(2)).toEqual([[LONG.b], [LONG.c]]);
		expect(index.state).toEqual({ kind: 'ready', total: 3 });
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
		expect(index.state).toEqual({ kind: 'ready', total: 2 });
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
		world.version++;
		await lint(index, 'clean');
		service.hold = false;
		answers[0]!();
		await settle();
		expect(sent).toEqual([[LONG.a], ['D']]);
		expect(index.state).toEqual({ kind: 'ready', total: 2 });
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
		expect(index.state).toEqual({ kind: 'ready', total: 2 });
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

	it('stops at the first failure until it is turned off and on, or given another key', async () => {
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
		expect(index.state).toEqual({ kind: 'ready', total: 2 });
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
		expect(index.state).toEqual({ kind: 'ready', total: 2 });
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
		expect(index.state).toEqual({ kind: 'ready', total: 2 });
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
		expect(index.state).toEqual({ kind: 'ready', total: 2 });
	});

	it('looks for no changes once ready, until turned off and on or the folders change', async () => {
		const { world, sent, start, lint } = setup({ a: 'A' });
		const { index } = start();
		index.refresh();
		await settle();
		const edit = async (text: string) => {
			world.contents = { a: text };
			world.version++;
			await lint(index, 'pending');
			await lint(index, 'clean');
		};
		await edit('B');
		expect(index.state).toEqual({ kind: 'ready', total: 1 });
		expect(sent).toEqual([['A']]);
		world.scope = 'Other';
		index.refresh();
		await settle();
		expect(sent).toEqual([['A'], ['B']]);
		await edit('C');
		expect(sent).toHaveLength(2);
		world.key = null;
		index.refresh();
		world.key = KEY;
		index.refresh();
		await settle();
		expect(sent.slice(2)).toEqual([['C']]);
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
		saveNow!();
		await settle();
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
