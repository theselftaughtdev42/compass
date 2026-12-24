import { describe, expect, it } from 'vitest';
import { LintRun } from './lint-store';
import { PanelStateInput, panelState } from './panel-state';

const RUN: LintRun = { notes: [], issues: [], mainNotesFolder: 'Main' };

/** The panel's view with a run, on **All notes**, unless given. */
function view(input: Partial<Omit<PanelStateInput, 'store'>> & { store?: Partial<PanelStateInput['store']> } = {}) {
	return panelState({
		tab: 'all',
		mainNoteActive: true,
		...input,
		store: { run: RUN, folderIsSet: true, missingFolder: null, ...input.store },
	});
}

describe('panelState', () => {
	it('asks for a main notes folder when none is set, over everything', () => {
		expect(view({ store: { folderIsSet: false, run: null } })).toEqual({ kind: 'no-folder' });
	});

	it('shows a missing main notes folder over everything', () => {
		for (const run of [RUN, null]) {
			const shown = view({ tab: 'note', mainNoteActive: false, store: { run, missingFolder: 'Main' } });
			expect(shown).toEqual({ kind: 'missing-folder', folder: 'Main' });
		}
	});

	it('shows "linting" before the first run', () => {
		expect(view({ store: { run: null } })).toEqual({ kind: 'linting' });
	});

	it('shows "no active note" on This note without an active main note', () => {
		expect(view({ tab: 'note', mainNoteActive: false })).toEqual({ kind: 'no-active-note', run: RUN });
	});

	it('shows results on This note with an active main note, and on All notes without one', () => {
		expect(view({ tab: 'note' })).toEqual({ kind: 'results', run: RUN });
		expect(view({ mainNoteActive: false })).toEqual({ kind: 'results', run: RUN });
	});
});
