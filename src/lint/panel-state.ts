/**
 * What the Compass panel shows, decided from the lint store's state. Pure, so it can be tested
 * without the panel. The panel still holds no lint state (ADR 0001).
 */

import { LintRun } from './lint-store';
import { LintScope } from './report';

/** A Compass panel tab that shows the lint run, named after the scope kind it shows. */
export type LintTabId = LintScope['kind'];

/** Any Compass panel tab. **Similar notes** isn't about lint, so {@link panelView} doesn't cover it. */
export type PanelTabId = LintTabId | 'similar';

/** The lint store's state the panel reads. */
export interface PanelStoreState {
	run: LintRun | null;
	/** Whether a main notes folder is set. */
	folderIsSet: boolean;
	missingFolder: string | null;
}

export interface PanelStateInput {
	store: PanelStoreState;
	tab: LintTabId;
	/** Whether the active file is a main note from the run. */
	mainNoteActive: boolean;
}

/** The main view of a lint tab. */
export type PanelView =
	/** No main notes folder set, so nothing is linted. */
	| { kind: 'no-folder' }
	| { kind: 'missing-folder'; folder: string }
	/** No run yet: the first lint is on its way. */
	| { kind: 'linting' }
	/** **This note** without an active main note from the run. */
	| { kind: 'no-active-note'; run: LintRun }
	| { kind: 'results'; run: LintRun };

export function panelView({ store, tab, mainNoteActive }: PanelStateInput): PanelView {
	const { run, folderIsSet, missingFolder } = store;
	if (!folderIsSet) return { kind: 'no-folder' };
	if (missingFolder !== null) return { kind: 'missing-folder', folder: missingFolder };
	if (!run) return { kind: 'linting' };
	return tab === 'note' && !mainNoteActive ? { kind: 'no-active-note', run } : { kind: 'results', run };
}
