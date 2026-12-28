import { missingFolderMessage } from '../lint/vault-notes';
import type { NoteIndexState, StopReason } from '../similar-notes/note-index';
import type { SimilarNotes } from '../similar-notes/similar-notes';
import { INDEX_FOLDER } from '../utils/constants';
import { EmptyStateOptions, renderEmptyState } from './panel-chrome';

export interface SimilarNotesTabOptions {
	similarNotes: Pick<SimilarNotes, 'state' | 'missingKey'>;
	index: NoteIndexState;
	/** The main notes folder set, if it doesn't exist. */
	missingFolder: string | null;
	/** Shows the vault's lint issues. */
	showLintIssues: () => void;
}

/** The **Similar notes** tab, which can't show similar notes yet: it says how getting them ready is going. */
export function renderSimilarNotes(panel: HTMLElement, options: SimilarNotesTabOptions): void {
	renderEmptyState(panel, contentOf(options));
}

function contentOf({ similarNotes, index, missingFolder, showLintIssues }: SimilarNotesTabOptions): EmptyStateOptions {
	const { state, missingKey } = similarNotes;
	if (state === 'needs-key') {
		const how = missingKey ? `Add it under the name "${missingKey}"` : 'Add it';
		return { icon: 'key-round', text: `Similar notes needs your Voyage key. ${how} in Settings → Compass.` };
	}
	switch (index.kind) {
		case 'off':
		case 'waiting':
			return { icon: 'loader', text: 'Waiting for the lint to finish…' };
		case 'lint-issues':
			return {
				icon: 'alert-triangle',
				text: 'Similar notes is on hold while your main notes have lint issues. It carries on once they are fixed.',
				link: { text: 'Show lint issues', onSelect: showLintIssues },
			};
		case 'no-usable-folder':
			return missingFolder === null
				? { icon: 'folder-cog', text: 'Set your main notes folder in Settings → Compass to use Similar notes.' }
				: { icon: 'alert-triangle', text: missingFolderMessage(missingFolder) };
		case 'starting':
			return { icon: 'loader', text: 'Checking which notes to prepare…' };
		case 'preparing':
			return { icon: 'loader', text: `Preparing your notes: ${index.done} of ${index.total}` };
		case 'ready':
			return {
				icon: 'circle-check',
				text: `Ready: ${index.total} ${index.total === 1 ? 'note' : 'notes'} prepared.${waitingText(index.waiting)} Compass can't show similar notes yet.`,
			};
		case 'stopped':
			return { icon: 'alert-triangle', text: `Preparing your notes has stopped. ${STOP_REASONS[index.reason]}` };
	}
}

function waitingText(waiting: number): string {
	if (waiting === 0) return '';
	return waiting === 1 ? ' 1 changed note is to be updated soon.' : ` ${waiting} changed notes are to be updated soon.`;
}

const TRY_AGAIN = 'To try again, turn "Find similar notes" off and on in Settings → Compass.';

const STOP_REASONS: Record<StopReason, string> = {
	'rejected-key': 'Voyage rejected your key. Check it in Settings → Compass.',
	'no-credit': `Your Voyage account has no credit left. ${TRY_AGAIN}`,
	'too-many-requests': `Voyage had too many requests from your account. Wait a minute first. ${TRY_AGAIN}`,
	offline: `Compass couldn't reach Voyage. ${TRY_AGAIN}`,
	'text-refused': `Voyage refused the text of a note. ${TRY_AGAIN}`,
	other: `Voyage failed to answer as expected. ${TRY_AGAIN}`,
	'index-files': `Compass couldn't read or save its files in the ${INDEX_FOLDER} folder. ${TRY_AGAIN}`,
};
