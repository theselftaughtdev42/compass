import { describe, expect, it } from 'vitest';
import { LintRun } from './lint-store';
import { PanelStateInput, panelState } from './panel-state';

const RUN: LintRun = { notes: [], issues: [], mainNotesFolder: 'Main', ranAt: 0 };

/** The panel state with a fresh run, **Lint automatically** on, on **All notes**, unless given. */
function state(input: Partial<Omit<PanelStateInput, 'store'>> & { store?: Partial<PanelStateInput['store']> } = {}) {
	return panelState({
		autoLint: true,
		tab: 'all',
		mainNoteActive: true,
		...input,
		store: { run: RUN, folderIsSet: true, missingFolder: null, stale: false, ...input.store },
	});
}

describe('panelState', () => {
	it('asks for a main notes folder when none is set, over everything', () => {
		for (const autoLint of [true, false]) {
			const s = state({ autoLint, store: { folderIsSet: false, run: null, stale: true } });
			expect(s).toEqual({ view: { kind: 'no-folder' }, showStale: false, showRerun: false });
		}
	});

	it('shows a missing main notes folder over everything', () => {
		for (const autoLint of [true, false]) {
			for (const run of [RUN, null]) {
				const s = state({ autoLint, tab: 'note', mainNoteActive: false, store: { run, missingFolder: 'Main', stale: true } });
				expect(s.view).toEqual({ kind: 'missing-folder', folder: 'Main' });
				expect(s.showStale).toBe(false);
			}
		}
	});

	it('shows "linting" before the first run with Lint automatically on', () => {
		expect(state({ store: { run: null } }).view).toEqual({ kind: 'linting' });
	});

	it('shows "not run yet" before the first run with Lint automatically off', () => {
		expect(state({ autoLint: false, store: { run: null } }).view).toEqual({ kind: 'not-run' });
	});

	it('shows "no active note" on This note without an active main note', () => {
		expect(state({ tab: 'note', mainNoteActive: false }).view).toEqual({ kind: 'no-active-note', run: RUN });
	});

	it('shows results on This note with an active main note, and on All notes without one', () => {
		expect(state({ tab: 'note' }).view).toEqual({ kind: 'results', run: RUN });
		expect(state({ mainNoteActive: false }).view).toEqual({ kind: 'results', run: RUN });
	});

	it('shows the stale notice only when the run is stale', () => {
		expect(state().showStale).toBe(false);
		expect(state({ store: { stale: true } }).showStale).toBe(true);
		expect(state({ tab: 'note', mainNoteActive: false, store: { stale: true } }).showStale).toBe(true);
	});

	it('hides the stale notice before the first run, even when stale', () => {
		for (const autoLint of [true, false]) {
			expect(state({ autoLint, store: { run: null, stale: true } }).showStale).toBe(false);
		}
	});

	it('shows the re-run button with Lint automatically off or a stale run', () => {
		expect(state().showRerun).toBe(false);
		expect(state({ autoLint: false }).showRerun).toBe(true);
		expect(state({ autoLint: false, store: { stale: true } }).showRerun).toBe(true);
		expect(state({ store: { stale: true } }).showRerun).toBe(true);
	});
});
