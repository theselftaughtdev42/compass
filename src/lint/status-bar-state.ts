/**
 * What the status bar item shows, decided from the lint store's state. Pure, so it can be tested
 * without Obsidian. The item holds no lint state (ADR 0001).
 */

import { LintRun } from './lint-store';

/** The lint store's state the status bar item reads. */
export interface StatusBarStoreState {
	run: LintRun | null;
	/** Whether a main notes folder is set. */
	folderIsSet: boolean;
	missingFolder: string | null;
	/** The **Lint automatically** setting, as the store reads it. */
	autoLint: boolean;
}

export interface StatusBarStateInput {
	store: StatusBarStoreState;
	/** The **Show in status bar** setting. */
	showInStatusBar: boolean;
}

export type StatusBarState =
	/** **Lint automatically** or **Show in status bar** off, or no lint run yet. */
	| { kind: 'hidden' }
	| { kind: 'no-folder' }
	| { kind: 'missing-folder' }
	| { kind: 'issues'; count: number };

export function statusBarState({ store, showInStatusBar }: StatusBarStateInput): StatusBarState {
	if (!store.autoLint || !showInStatusBar) return { kind: 'hidden' };
	if (!store.folderIsSet) return { kind: 'no-folder' };
	if (store.missingFolder !== null) return { kind: 'missing-folder' };
	if (!store.run) return { kind: 'hidden' };
	return { kind: 'issues', count: store.run.issues.length };
}

/** The item's label for a shown state. */
export function statusBarLabel(state: Exclude<StatusBarState, { kind: 'hidden' }>): string {
	if (state.kind === 'no-folder') return 'Set folder';
	if (state.kind === 'missing-folder') return 'Folder missing';
	if (state.count === 0) return 'No issues';
	return state.count === 1 ? '1 issue' : `${state.count} issues`;
}
