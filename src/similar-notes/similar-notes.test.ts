import { describe, expect, it, vi } from 'vitest';
import type { LintState } from '../lint/lint-store';
import { similarNotesDeps } from '../tests/support/similar-notes';
import type { NoteKind } from '../utils/folder-path';
import type { NoteIndexState, SearchResult } from './note-index';
import { SimilarNotes } from './similar-notes';

/** Similar notes over settings and secrets the test can change. */
function setup({ similarNotes = false, voyageKeySecret = '', secrets = [] as string[] } = {}) {
	const settings = { similarNotes, voyageKeySecret };
	const similar = new SimilarNotes(similarNotesDeps({ settings: () => settings, hasSecret: (name) => secrets.includes(name) }));
	const listener = vi.fn();
	const stop = similar.onStateChange(listener);
	return { settings, secrets, similar, listener, stop };
}

describe('SimilarNotes', () => {
	it('is off until turned on, even with a key', () => {
		expect(setup().similar.state).toBe('off');
		expect(setup({ voyageKeySecret: 'voyage', secrets: ['voyage'] }).similar.state).toBe('off');
	});

	it('needs a key when none is chosen, or the chosen one is not on this device', () => {
		expect(setup({ similarNotes: true, secrets: ['other'] }).similar.state).toBe('needs-key');
		expect(setup({ similarNotes: true, voyageKeySecret: 'voyage', secrets: ['other'] }).similar.state).toBe('needs-key');
	});

	it('has a key once the chosen secret exists', () => {
		expect(setup({ similarNotes: true, voyageKeySecret: 'voyage', secrets: ['voyage'] }).similar.state).toBe('has-key');
	});

	it('tells listeners when the state changes, and only then', () => {
		const { settings, secrets, similar, listener, stop } = setup();
		similar.refresh();
		expect(listener).not.toHaveBeenCalled();
		settings.similarNotes = true;
		similar.refresh();
		similar.refresh();
		expect(listener).toHaveBeenCalledTimes(1);
		settings.voyageKeySecret = 'voyage';
		secrets.push('voyage');
		similar.refresh();
		expect(listener).toHaveBeenCalledTimes(2);
		stop();
		settings.similarNotes = false;
		similar.refresh();
		expect(listener).toHaveBeenCalledTimes(2);
	});

	it('names the chosen key while this device lacks it, on or off', () => {
		expect(setup({ similarNotes: true }).similar.missingKey).toBe('');
		expect(setup({ voyageKeySecret: 'voyage', secrets: ['voyage'] }).similar.missingKey).toBe('');
		for (const similarNotes of [false, true]) {
			expect(setup({ similarNotes, voyageKeySecret: 'voyage' }).similar.missingKey).toBe('voyage');
		}
	});

	it('tells listeners when the missing key changes but the state does not', () => {
		const { settings, secrets, similar, listener } = setup({ voyageKeySecret: 'voyage' });
		similar.refresh();
		expect(listener).not.toHaveBeenCalled();
		settings.voyageKeySecret = 'other';
		similar.refresh();
		similar.refresh();
		expect(listener).toHaveBeenCalledTimes(1);
		secrets.push('other');
		similar.refresh();
		expect(listener).toHaveBeenCalledTimes(2);
	});

	it('says nothing about the state it starts in', () => {
		const { similar, listener } = setup({ similarNotes: true });
		similar.refresh();
		expect(listener).not.toHaveBeenCalled();
	});
});

describe('SimilarNotes, asking', () => {
	const READY: NoteIndexState = { kind: 'ready', total: 4, waiting: 0 };
	const FOUND: SearchResult = {
		ok: true,
		notes: [
			{ path: 'Main/1b-Last.md', similarity: 0.95 },
			{ path: 'Sleeping/Old.md', similarity: 0.828 },
			{ path: 'Main/1a-First.md', similarity: 0.8279 },
			{ path: 'Main/1.md', similarity: 0.581 },
			{ path: 'Main/2.md', similarity: 0.5809 },
		],
	};

	/** Similar notes with a key, over a vault, a lint state and a note index the test can change. */
	function asking(result: SearchResult | null = FOUND) {
		const world = { on: true, lint: 'clean' as LintState, state: READY, outOfDate: 0, result, folders: 'Main', key: 'pa-made-up' as string | null };
		const kinds = new Map<string, NoteKind>([
			['Main/1.md', 'main'],
			['Main/1a-First.md', 'main'],
			['Main/1b-Last.md', 'main'],
			['Main/2.md', 'main'],
			['Sleeping/Old.md', 'sleeping'],
			['Inbox/Idea.md', 'other'],
		]);
		const answers: ((result: SearchResult) => void)[] = [];
		const findSimilar = vi.fn<(path: string) => Promise<SearchResult>>(() =>
			world.result ? Promise.resolve(world.result) : new Promise((resolve) => answers.push(resolve)),
		);
		const tryAgain = vi.fn();
		const putToSleep = vi.fn();
		const establish = vi.fn();
		const similar = new SimilarNotes(
			similarNotesDeps({
				settings: () => ({ similarNotes: world.on, voyageKeySecret: 'voyage' }),
				index: () => ({ state: world.state, skipped: [], outOfDate: world.outOfDate, findSimilar, tryAgain, trySkippedAgain: () => undefined }),
				folders: () => world.folders,
				key: () => world.key,
				lintState: () => world.lint,
				noteKind: (path) => kinds.get(path) ?? null,
				mainNoteNames: () =>
					[...kinds].filter(([, kind]) => kind === 'main').map(([path]) => path.slice(path.indexOf('/') + 1, -3)),
				putToSleep,
				establish,
			}),
		);
		const change = async (changed: Partial<typeof world>) => {
			Object.assign(world, changed);
			similar.refresh();
			await settle();
		};
		return { similar, kinds, answers, findSimilar, tryAgain, putToSleep, establish, change };
	}
	const settle = () => new Promise((resolve) => setTimeout(resolve));
	const ask = async (similar: SimilarNotes, path = 'Inbox/Idea.md') => {
		similar.ask(path);
		await settle();
	};
	const results = (similar: SimilarNotes) => {
		const { request } = similar;
		if (request?.kind !== 'results') throw new Error(`no results: ${JSON.stringify(request)}`);
		return request;
	};

	it('shows nothing until asked', () => {
		expect(asking().similar.request).toBeNull();
	});

	it('lists notes from the cutoff up with strength and place, a new chain and putting to sleep', async () => {
		const { similar } = asking();
		await ask(similar);
		expect(similar.request).toEqual({
			kind: 'results',
			note: { path: 'Inbox/Idea.md', name: 'Idea' },
			similar: [
				{
					path: 'Main/1b-Last.md',
					name: '1b-Last',
					strength: 'strong',
					asleep: false,
					place: { kind: 'next', id: '1c' },
				},
				{ path: 'Sleeping/Old.md', name: 'Old', strength: 'strong', asleep: true, place: null },
				{
					path: 'Main/1a-First.md',
					name: '1a-First',
					strength: 'weak',
					asleep: false,
					place: { kind: 'branch', id: '1a1' },
				},
				{ path: 'Main/1.md', name: '1', strength: 'weak', asleep: false, place: expect.anything() as object },
			],
			newChain: { ok: true, id: '3a', previous: null },
			canSleep: true,
			outOfDate: false,
		});
	});

	it('lists at most 10', async () => {
		const { similar } = asking({
			ok: true,
			notes: Array.from({ length: 12 }, (_, i) => ({ path: `Sleeping/${i}.md`, similarity: 0.9 - i / 100 })),
		});
		await ask(similar);
		expect(results(similar).similar.map(({ name }) => name)).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']);
	});

	it('works places out again as main notes come and go', async () => {
		const { similar, kinds } = asking();
		await ask(similar);
		kinds.set('Main/1c.md', 'main');
		expect(results(similar).similar[0]?.place).toEqual({ kind: 'branch', id: '1b1' });
		kinds.delete('Main/1b-Last.md');
		expect(results(similar).similar[0]).toMatchObject({ name: '1b-Last', place: null });
	});

	it('does not offer putting a sleeping note to sleep, and puts any other to sleep', async () => {
		const { similar, kinds, putToSleep } = asking();
		await ask(similar, 'Sleeping/Old.md');
		expect(results(similar).canSleep).toBe(false);
		await ask(similar);
		similar.putToSleep();
		expect(putToSleep).toHaveBeenCalledWith('Inbox/Idea.md');
		kinds.set('Sleeping/Idea.md', 'sleeping');
		similar.noteRenamed('Sleeping/Idea.md', 'Inbox/Idea.md');
		expect(results(similar)).toMatchObject({ note: { path: 'Sleeping/Idea.md' }, canSleep: false });
	});

	it('establishes the note asked about at the place picked', async () => {
		const { similar, establish } = asking();
		similar.establish(null);
		expect(establish).not.toHaveBeenCalled();
		await ask(similar);
		similar.establish('Main/1b-Last.md');
		expect(establish).toHaveBeenLastCalledWith('Inbox/Idea.md', 'Main/1b-Last.md');
		similar.establish(null);
		expect(establish).toHaveBeenLastCalledWith('Inbox/Idea.md', null);
	});

	it('follows renames of the notes it lists', async () => {
		const { similar, kinds } = asking();
		await ask(similar);
		kinds.set('Main/1b-New.md', 'main');
		kinds.delete('Main/1b-Last.md');
		similar.noteRenamed('Main/1b-New.md', 'Main/1b-Last.md');
		expect(results(similar).similar[0]).toMatchObject({ name: '1b-New', place: { kind: 'next', id: '1c' } });
	});

	it('waits for a pending lint and for notes to be prepared, then asks once', async () => {
		const { similar, findSimilar, change } = asking();
		await change({ lint: 'pending', state: { kind: 'waiting' } });
		await ask(similar);
		expect(similar.request).toMatchObject({ kind: 'waiting', on: { kind: 'waiting' } });
		await change({ lint: 'clean', state: { kind: 'preparing', done: 1, total: 4 } });
		expect(similar.request).toMatchObject({ kind: 'waiting', on: { kind: 'preparing', done: 1, total: 4 } });
		expect(findSimilar).not.toHaveBeenCalled();
		await change({ state: READY });
		expect(similar.request?.kind).toBe('results');
		expect(findSimilar).toHaveBeenCalledTimes(1);
	});

	it.each(['has-issues', 'no-usable-folder'] as const)('shows no results from when lint says %s until it is clean', async (lint) => {
		const { similar, change } = asking();
		await ask(similar);
		await change({ lint: 'pending' });
		expect(similar.request?.kind).toBe('results');
		// Even if processing had stopped, which the index says first.
		await change({ lint, state: { kind: 'stopped', reason: 'offline' } });
		expect(similar.request).toMatchObject({ kind: 'waiting', on: { kind: lint === 'has-issues' ? 'lint-issues' : lint } });
		await change({ lint: 'pending' });
		expect(similar.request).toMatchObject({ kind: 'waiting', on: { kind: 'waiting' } });
		await change({ lint: 'clean' });
		expect(similar.request?.kind).toBe('results');
	});

	it('keeps results while notes are edited, but finds them again once a folder setting changes', async () => {
		const { similar, findSimilar, change } = asking();
		await ask(similar);
		// An edit makes the lint pending, then the note out of date and embedded again.
		await change({ lint: 'pending', state: { kind: 'waiting' } });
		expect(similar.request?.kind).toBe('results');
		await change({ lint: 'clean', state: { kind: 'ready', total: 3, waiting: 1 }, outOfDate: 1 });
		await change({ state: { kind: 'preparing', done: 3, total: 4 } });
		await change({ state: READY, outOfDate: 0 });
		expect(similar.request?.kind).toBe('results');
		expect(findSimilar).toHaveBeenCalledTimes(1);

		const listener = vi.fn();
		similar.onStateChange(listener);
		await change({ folders: 'Other', lint: 'pending', state: { kind: 'waiting' } });
		expect(listener).toHaveBeenCalled();
		expect(similar.request).toMatchObject({ kind: 'waiting', on: { kind: 'waiting' } });
		await change({ lint: 'clean', state: { kind: 'preparing', done: 1, total: 4 } });
		expect(similar.request).toMatchObject({ kind: 'waiting', on: { kind: 'preparing', done: 1, total: 4 } });
		await change({ state: READY });
		expect(similar.request?.kind).toBe('results');
		expect(findSimilar).toHaveBeenCalledTimes(2);
	});

	it('asks again by itself after a failure once there is another key, but keeps results', async () => {
		const { similar, findSimilar, change } = asking({ ok: false, reason: 'rejected-key' });
		await ask(similar);
		await change({});
		expect(similar.request).toMatchObject({ kind: 'failed', reason: 'rejected-key' });
		await change({ key: 'pa-other', state: { kind: 'starting' }, result: FOUND });
		expect(similar.request).toMatchObject({ kind: 'waiting', on: { kind: 'starting' } });
		await change({ state: READY });
		expect(similar.request?.kind).toBe('results');
		await change({ key: 'pa-made-up', state: { kind: 'starting' } });
		expect(similar.request?.kind).toBe('results');
		expect(findSimilar).toHaveBeenCalledTimes(2);
	});

	it('says why a request failed, and tries again when asked', async () => {
		const { similar, tryAgain, change } = asking({ ok: false, reason: 'offline' });
		await ask(similar);
		expect(similar.request).toEqual({ kind: 'failed', note: { path: 'Inbox/Idea.md', name: 'Idea' }, reason: 'offline' });
		await change({ result: FOUND });
		expect(similar.request?.kind).toBe('failed');
		tryAgain.mockClear();
		similar.tryAgain();
		await settle();
		expect(tryAgain).toHaveBeenCalledTimes(1);
		expect(similar.request?.kind).toBe('results');
	});

	it('fails if preparing the notes stops', async () => {
		const { similar, change } = asking();
		await change({ state: { kind: 'preparing', done: 1, total: 4 } });
		await ask(similar);
		await change({ state: { kind: 'stopped', reason: 'no-credit' } });
		expect(similar.request).toMatchObject({ kind: 'failed', reason: 'no-credit' });
	});

	it('asks again after an interruption', async () => {
		const { similar, answers, change } = asking(null);
		await ask(similar);
		await change({ state: { kind: 'waiting' }, lint: 'pending', result: FOUND });
		answers[0]!({ ok: false, reason: 'interrupted' });
		await settle();
		expect(similar.request?.kind).toBe('waiting');
		await change({ state: READY, lint: 'clean' });
		expect(similar.request?.kind).toBe('results');
	});

	it('shows only the answer to the latest request', async () => {
		const { similar, answers } = asking(null);
		await ask(similar);
		await ask(similar, 'Sleeping/Old.md');
		answers[1]!(FOUND);
		await settle();
		answers[0]!({ ok: false, reason: 'offline' });
		await settle();
		expect(results(similar).note.name).toBe('Old');
	});

	it('says once some notes are out of date, until asked again', async () => {
		const { similar, change } = asking();
		await ask(similar);
		await change({ outOfDate: 1 });
		await change({ outOfDate: 0 });
		expect(results(similar).outOfDate).toBe(true);
		similar.tryAgain();
		await settle();
		expect(results(similar).outOfDate).toBe(false);
	});

	it('forgets the request when turned off, or the note is gone or becomes a main note', async () => {
		const { similar, kinds, change } = asking();
		await ask(similar);
		kinds.set('Inbox/Idea.md', 'main');
		expect(similar.request).toBeNull();
		kinds.set('Inbox/Idea.md', 'other');
		await change({ on: false });
		await change({ on: true });
		expect(similar.request).toBeNull();
		await ask(similar, 'Gone.md');
		expect(similar.request).toBeNull();
	});

	it('tells listeners as a request goes on', async () => {
		const { similar } = asking();
		const seen: (string | undefined)[] = [];
		similar.onStateChange(() => seen.push(similar.request?.kind));
		await ask(similar);
		expect(seen).toEqual(['waiting', 'results']);
	});
});
