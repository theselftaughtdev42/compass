/**
 * What the Compass panel shows, decided from the lint store's state. Pure, so it can be tested
 * without the panel. The panel still holds no lint state (ADR 0001).
 */

import { LintRun } from './lint-store';
import { LintScope } from './report';

/** A Compass panel tab, named after the scope kind it shows. */
export type LintTabId = LintScope['kind'];

/** The lint store's state the panel reads. */
export interface PanelStoreState {
	run: LintRun | null;
	/** Whether a main notes folder is set. */
	folderIsSet: boolean;
	missingFolder: string | null;
	stale: boolean;
}

export interface PanelStateInput {
	store: PanelStoreState;
	/** The **Lint automatically** setting. */
	autoLint: boolean;
	tab: LintTabId;
	/** Whether the active file is a main note from the run. */
	mainNoteActive: boolean;
}

/** The panel's main view. */
export type PanelView =
	/** No main notes folder set, so nothing is linted. */
	| { kind: 'no-folder' }
	| { kind: 'missing-folder'; folder: string }
	/** No run yet, with **Lint automatically** on: the first lint is on its way. */
	| { kind: 'linting' }
	/** No run yet, with **Lint automatically** off. */
	| { kind: 'not-run' }
	/** **This note** without an active main note from the run. */
	| { kind: 'no-active-note'; run: LintRun }
	| { kind: 'results'; run: LintRun };

export interface PanelState {
	view: PanelView;
	/** Whether the "Results may be out of date" notice shows. */
	showStale: boolean;
	/** Whether the re-run button shows: **Lint automatically** off, or the run stale. */
	showRerun: boolean;
}

export function panelState({ store, autoLint, tab, mainNoteActive }: PanelStateInput): PanelState {
	const { run, folderIsSet, missingFolder, stale } = store;
	if (!folderIsSet) return { view: { kind: 'no-folder' }, showStale: false, showRerun: false };
	const showRerun = !autoLint || stale;
	if (missingFolder !== null) {
		return { view: { kind: 'missing-folder', folder: missingFolder }, showStale: false, showRerun };
	}
	if (!run) return { view: { kind: autoLint ? 'linting' : 'not-run' }, showStale: false, showRerun };
	const view: PanelView =
		tab === 'note' && !mainNoteActive ? { kind: 'no-active-note', run } : { kind: 'results', run };
	return { view, showStale: stale, showRerun };
}
