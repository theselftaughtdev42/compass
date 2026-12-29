import { missingFolderMessage } from '../lint/vault-notes';
import type { NoteIndexState, SearchFailure, SkippedNote, StopReason } from '../similar-notes/note-index';
import type { SimilarNote, SimilarNotes, SimilarNotesRequest } from '../similar-notes/similar-notes';
import { INDEX_FOLDER } from '../utils/constants';
import type { NoteRef } from '../utils/folder-path';
import { EmptyStateOptions, PanelAction, renderAction, renderEmptyState } from './panel-chrome';

export interface SimilarNotesTabOptions {
	similarNotes: Pick<SimilarNotes, 'state' | 'missingKey' | 'request' | 'tryAgain' | 'skipped' | 'trySkippedAgain' | 'putToSleep' | 'establish'>;
	index: NoteIndexState;
	/** The main notes folder set, if it doesn't exist. */
	missingFolder: string | null;
	/** Shows the vault's lint issues. */
	showLintIssues: () => void;
	/** Adds a note's name, which opens it. */
	addNoteLink: (parent: HTMLElement, note: NoteRef) => void;
}

type Results = Extract<SimilarNotesRequest, { kind: 'results' }>;

/**
 * The **Similar notes** tab: the results of the user's latest request, or what holds them up. Without a request,
 * how getting the notes ready is going. Either way, any notes that couldn't be prepared are named underneath.
 */
export function renderSimilarNotes(panel: HTMLElement, options: SimilarNotesTabOptions): void {
	const { similarNotes, index } = options;
	const { state, missingKey, request } = similarNotes;
	if (state === 'needs-key') {
		const how = missingKey ? `Add it under the name "${missingKey}"` : 'Add it';
		renderEmptyState(panel, { icon: 'key-round', text: `Similar notes needs your Voyage key. ${how} in Settings → Compass.` });
	} else if (request?.kind === 'results') {
		renderResults(panel, request, options);
	} else if (request?.kind === 'failed') {
		renderEmptyState(panel, {
			icon: 'alert-triangle',
			text: `Couldn't find notes similar to "${request.note.name}". ${FAILURES[request.reason]}`,
			link: tryAgainLink(similarNotes),
		});
	} else if (request?.on.kind === 'ready') {
		renderEmptyState(panel, { icon: 'loader', text: `Finding notes similar to "${request.note.name}"…` });
	} else {
		renderEmptyState(panel, progressOf(request?.on ?? index, options));
	}
	if (state === 'has-key') renderSkipped(panel, options);
}

const SKIPPED: Record<SkippedNote['reason'], string> = {
	'text-refused': 'Voyage refused these notes. The rest carry on without them.',
	'too-long':
		'These notes may be too long for what Voyage lets your account send a minute, which is more once you add a payment card there. The rest carry on without them.',
};

/** Names the notes that couldn't be prepared, by reason. */
function renderSkipped(panel: HTMLElement, { similarNotes, addNoteLink }: SimilarNotesTabOptions): void {
	const { skipped } = similarNotes;
	if (skipped.length === 0) return;
	const section = panel.createDiv({ cls: 'compass-similar-skipped' });
	section.createDiv({ cls: 'compass-lint-section', text: 'Notes left out' });
	for (const reason of ['text-refused', 'too-long'] as const) {
		const notes = skipped.filter((note) => note.reason === reason);
		if (notes.length === 0) continue;
		section.createDiv({ cls: 'compass-lint-hint', text: SKIPPED[reason] });
		for (const note of notes) addNoteLink(section.createDiv({ cls: 'compass-similar-skipped-note' }), note);
	}
	renderAction(section, { text: 'Try these notes again', onSelect: () => similarNotes.trySkippedAgain() });
}

function progressOf(index: NoteIndexState, { similarNotes, missingFolder, showLintIssues }: SimilarNotesTabOptions): EmptyStateOptions {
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
		case 'offline':
			return { icon: 'wifi-off', text: "Compass can't reach Voyage. It carries on once you are back online." };
		case 'starting':
			return { icon: 'loader', text: 'Checking which notes to prepare…' };
		case 'preparing':
			return { icon: 'loader', text: `Preparing your notes: ${index.done} of ${index.total}${delayText(index.delay)}` };
		case 'ready':
			return {
				icon: 'circle-check',
				text: `Ready: ${index.total} ${index.total === 1 ? 'note' : 'notes'} prepared.${waitingText(index.waiting)} Run "Find similar notes" on a note that isn't a main note, or right-click it.`,
			};
		case 'stopped':
			return {
				icon: 'alert-triangle',
				text: stoppedText(index.reason),
				link: tryAgainLink(similarNotes),
			};
	}
}

/** Says that preparing the notes has stopped, and why. */
export function stoppedText(reason: StopReason): string {
	return `Preparing your notes has stopped. ${STOP_REASONS[reason]}`;
}

function delayText(delay: 'failing' | 'slowed' | undefined): string {
	switch (delay) {
		case 'failing':
			return ". Voyage isn't answering as expected, so Compass will try again soon.";
		case 'slowed':
			return '. This takes longer, as Voyage limits how much your account can send a minute.';
		case undefined:
			return '';
	}
}

function tryAgainLink(similarNotes: SimilarNotesTabOptions['similarNotes']): PanelAction {
	return { text: 'Try again', onSelect: () => similarNotes.tryAgain() };
}

function waitingText(waiting: number): string {
	if (waiting === 0) return '';
	return waiting === 1 ? ' 1 changed note is to be updated soon.' : ` ${waiting} changed notes are to be updated soon.`;
}

const STOP_REASONS: Record<StopReason, string> = {
	'rejected-key': 'Voyage rejected your key. Check it in Settings → Compass.',
	'no-credit': 'Your Voyage account has no credit left.',
	'too-many-requests': 'Voyage had too many requests from your account. Wait a minute first.',
	offline: "Compass couldn't reach Voyage.",
	'text-refused': 'Voyage refused the text of a note.',
	other: 'Voyage failed to answer as expected.',
	'index-files': `Compass couldn't read or save its files in the ${INDEX_FOLDER} folder.`,
};

const FAILURES: Record<SearchFailure, string> = {
	...STOP_REASONS,
	'too-long':
		'Voyage had too many requests from your account, or the note is too long for what your account can send a minute. Wait a minute, or add a payment card to your Voyage account.',
	unreadable: "Compass couldn't read the note.",
	interrupted: 'It was interrupted.',
};

function renderResults(panel: HTMLElement, results: Results, { similarNotes, addNoteLink }: SimilarNotesTabOptions): void {
	const { note, similar, newChain, canSleep, outOfDate } = results;
	const header = panel.createDiv({ cls: 'compass-lint-header' });
	header.createDiv({ cls: 'compass-lint-meta', text: 'Similar to' });
	addNoteLink(header.createDiv({ cls: 'compass-lint-summary' }), note);
	if (outOfDate) {
		const line = header.createDiv({ cls: 'compass-lint-meta compass-similar-out-of-date' });
		line.appendText('Some main notes or sleeping notes are out of date in these results. ');
		renderAction(line, { text: 'Ask again', onSelect: () => similarNotes.tryAgain() });
	}

	if (similar.length === 0) renderEmptyState(panel, { icon: 'search-x', text: 'No similar notes found.' });
	const list = panel.createDiv({ cls: 'compass-similar-notes' });
	for (const one of similar) renderSimilarNote(list, one, { similarNotes, addNoteLink });

	panel.createDiv({ cls: 'compass-lint-section', text: 'Other options' });
	const chain = panel.createDiv({ cls: 'compass-similar-new-chain' });
	if (newChain.ok) renderButton(chain, { text: `New chain: ${newChain.id}`, onSelect: () => similarNotes.establish(null) });
	else chain.setText(`No new chain: ${newChain.reason}`);
	if (canSleep) renderButton(panel, { text: 'Put to sleep', onSelect: () => similarNotes.putToSleep() }, 'compass-similar-sleep');
}

function renderButton(parent: HTMLElement, { text, onSelect }: PanelAction, cls?: string): void {
	// Not registerDomEvent: the button goes away on the next render, and its listener with it.
	parent.createEl('button', { cls, text }).addEventListener('click', onSelect);
}

/** A similar note's name and how similar it is, with the place it offers underneath, which establishes the note asked about there. */
function renderSimilarNote(
	list: HTMLElement,
	note: SimilarNote,
	{ similarNotes, addNoteLink }: Pick<SimilarNotesTabOptions, 'similarNotes' | 'addNoteLink'>,
): void {
	const item = list.createDiv({ cls: 'compass-similar-note' });
	const row = item.createDiv({ cls: 'compass-similar-note-row' });
	addNoteLink(row.createDiv({ cls: 'compass-similar-note-name' }), note);
	row.createSpan({
		cls: `compass-similar-strength mod-${note.strength}`,
		text: note.strength === 'strong' ? 'Strong' : 'Weak',
	});
	const { asleep, place, path } = note;
	if (asleep) item.createDiv({ cls: 'compass-similar-place', text: 'Sleeping' });
	if (!place) return;
	const offer = item.createDiv({ cls: 'compass-similar-place' });
	renderButton(offer, { text: placeText(place), onSelect: () => similarNotes.establish(path) });
}

function placeText(place: NonNullable<SimilarNote['place']>): string {
	return `${place.kind === 'next' ? 'Next note' : 'Branch'}: ${place.id}`;
}
