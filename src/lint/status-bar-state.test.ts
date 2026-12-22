import { describe, expect, it } from 'vitest';
import { LintIssue } from '../compass-rules/combined-lint';
import { LintRun } from './lint-store';
import { StatusBarStateInput, statusBarLabel, statusBarState } from './status-bar-state';

function runWith(count: number): LintRun {
	return { notes: [], issues: Array.from({ length: count }, () => ({}) as LintIssue), mainNotesFolder: 'Main', ranAt: 0 };
}

/** The status bar state with a clean run and both settings on, unless given. */
function state(input: Partial<Omit<StatusBarStateInput, 'store'>> & { store?: Partial<StatusBarStateInput['store']> } = {}) {
	return statusBarState({
		showInStatusBar: true,
		...input,
		store: { run: runWith(0), folderIsSet: true, missingFolder: null, autoLint: true, ...input.store },
	});
}

describe('statusBarState', () => {
	it('is hidden with Lint automatically off, whatever else is true', () => {
		for (const showInStatusBar of [true, false]) {
			for (const missingFolder of [null, 'Main']) {
				expect(state({ showInStatusBar, store: { autoLint: false, missingFolder } })).toEqual({ kind: 'hidden' });
			}
		}
	});

	it('is hidden with Show in status bar off', () => {
		expect(state({ showInStatusBar: false })).toEqual({ kind: 'hidden' });
		expect(state({ showInStatusBar: false, store: { run: null, missingFolder: 'Main' } })).toEqual({ kind: 'hidden' });
	});

	it('is hidden before the first run', () => {
		expect(state({ store: { run: null } })).toEqual({ kind: 'hidden' });
	});

	it('asks for a main notes folder when none is set', () => {
		expect(state({ store: { folderIsSet: false, run: null } })).toEqual({ kind: 'no-folder' });
		expect(statusBarLabel({ kind: 'no-folder' })).toBe('Set folder');
	});

	it('shows a missing main notes folder over any count', () => {
		expect(state({ store: { run: null, missingFolder: 'Main' } })).toEqual({ kind: 'missing-folder' });
		expect(state({ store: { run: runWith(3), missingFolder: 'Main' } })).toEqual({ kind: 'missing-folder' });
	});

	it("gives the run's issue count, including 0", () => {
		expect(state()).toEqual({ kind: 'issues', count: 0 });
		expect(state({ store: { run: runWith(12) } })).toEqual({ kind: 'issues', count: 12 });
	});
});

describe('statusBarLabel', () => {
	it('labels counts and a missing folder', () => {
		expect(statusBarLabel({ kind: 'issues', count: 0 })).toBe('No issues');
		expect(statusBarLabel({ kind: 'issues', count: 1 })).toBe('1 issue');
		expect(statusBarLabel({ kind: 'issues', count: 12 })).toBe('12 issues');
		expect(statusBarLabel({ kind: 'missing-folder' })).toBe('Folder missing');
	});
});
