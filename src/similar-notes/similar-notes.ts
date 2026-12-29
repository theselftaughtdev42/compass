/** The Similar notes feature's state, request and results, kept free of `obsidian` imports so it can be tested. */
import { idsOf, NewNotePlan, planNewChain } from 'dotted-folgezettel';
import { placeBeside, PlaceBeside } from '../establish/place';
import type { LintState } from '../lint/lint-store';
import { basenameOf, NoteKind, NoteRef } from '../utils/folder-path';
import { NoteIndex, NoteIndexState, RankedNote, SearchFailure, SkippedNote, waitingOnLint } from './note-index';

/**
 * The least cosine similarity a similar note has, and the least a strong one has. Both come from a trial on real
 * notes (issue #169), and hold only for its model and for text prepared as in it.
 */
const SIMILARITY_CUTOFF = 0.581;
const STRONG_FROM = 0.828;

/** The most similar notes listed. */
const MAX_SIMILAR_NOTES = 10;

/**
 * What the feature can do now:
 * - `off`: the user hasn't turned it on, so nothing about it is shown outside settings;
 * - `needs-key`: no Voyage key is chosen, or the chosen one isn't in this device's secret storage;
 * - `has-key`: it is on and has a key.
 */
export type SimilarNotesState = 'off' | 'needs-key' | 'has-key';

/** The settings the feature reads. */
export interface SimilarNotesSettings {
	/** Whether the user has turned the feature on. */
	similarNotes: boolean;
	/** The name in Obsidian's secret storage of the user's Voyage key, never the key itself. `''` = none chosen. */
	voyageKeySecret: string;
}

/** What the feature needs from the plugin. */
export interface SimilarNotesDeps {
	/** The settings, as they are now. */
	settings(): SimilarNotesSettings;
	/** Whether this device's secret storage holds a secret called `name`. */
	hasSecret(name: string): boolean;
	index(): Pick<NoteIndex, 'state' | 'skipped' | 'outOfDate' | 'findSimilar' | 'tryAgain' | 'trySkippedAgain'>;
	/** Changes whenever the folders that decide which notes there are do. */
	folders(): string;
	/** The user's Voyage key while the feature is on, else null. */
	key(): string | null;
	lintState(): LintState;
	/** What the note at `path` is, or null if there is none. */
	noteKind(path: string): NoteKind | null;
	/** The filename, without `.md`, of every main note. */
	mainNoteNames(): string[];
	/** Puts the note at `path` to sleep, telling the user of any problem itself. */
	putToSleep(path: string): void;
	/**
	 * Asks the user to confirm the title of the note at `path`, then establishes it beside the main note at `beside`,
	 * or as a new chain if that is null, telling the user of any problem itself.
	 */
	establish(path: string, beside: string | null): void;
}

export interface SimilarNote extends NoteRef {
	strength: 'strong' | 'weak';
	/** Whether it is a sleeping note. */
	asleep: boolean;
	/** The place it offers. Null for a sleeping note, and one that is no longer a main note. */
	place: PlaceBeside | null;
}

/** The user's latest request for similar notes, as the Compass panel shows it. */
export type SimilarNotesRequest =
	/** No results can be shown yet, because of `on`. If that is a `ready` index, they are being found. */
	| { kind: 'waiting'; note: NoteRef; on: NoteIndexState }
	| { kind: 'failed'; note: NoteRef; reason: SearchFailure }
	| {
			kind: 'results';
			note: NoteRef;
			/** Most similar first. */
			similar: SimilarNote[];
			/** The new chain the note could start, or why it can't. */
			newChain: NewNotePlan;
			/** Whether to offer putting the note to sleep: not if it already is. */
			canSleep: boolean;
			/** Whether any main note or sleeping note has been out of date since the user asked. */
			outOfDate: boolean;
	  };

type Outcome = { ok: true; notes: RankedNote[]; outOfDate: boolean } | { ok: false; reason: SearchFailure };

interface Asked {
	path: string;
	searching: boolean;
	/** Null until it is answered, and again once it should be answered anew. */
	outcome: Outcome | null;
	/** The folders and key it was answered with. */
	answeredWith: { folders: string; key: string | null } | null;
}

/**
 * Holds the feature's state, the user's latest request and its results, which the Compass panel draws without
 * keeping any of them. Results are kept until the user asks again or a folder setting changes, but places are worked
 * out each time they are read.
 */
export class SimilarNotes {
	private readonly listeners = new Set<() => void>();
	private asked: Asked | null = null;
	/** Whether the last lint to finish was clean. While the next is pending, results shown stay, and those held back stay so. */
	private lastLintClean = true;
	/** The {@link summary} {@link listeners} were last told of. */
	private told: string;

	constructor(private readonly deps: SimilarNotesDeps) {
		this.told = this.summary();
	}

	get state(): SimilarNotesState {
		const { similarNotes, voyageKeySecret } = this.deps.settings();
		if (!similarNotes) return 'off';
		return voyageKeySecret !== '' && this.missingKey === '' ? 'has-key' : 'needs-key';
	}

	/**
	 * The name of the chosen key if this device doesn't have it, such as when the settings were synced from
	 * another device, else `''`. Known even while the feature is off, as the settings tab shows it then too.
	 */
	get missingKey(): string {
		const { voyageKeySecret } = this.deps.settings();
		return voyageKeySecret === '' || this.deps.hasSecret(voyageKeySecret) ? '' : voyageKeySecret;
	}

	/** The latest request, or null if there is none, or its note is gone or has become a main note. */
	get request(): SimilarNotesRequest | null {
		const { asked } = this;
		if (!asked) return null;
		const kind = this.deps.noteKind(asked.path);
		if (kind === null || kind === 'main') return null;
		const note = named(asked.path);
		const on = this.waitingOn(asked);
		if (on) return { kind: 'waiting', note, on };
		const { outcome } = asked;
		if (!outcome) return { kind: 'waiting', note, on: this.deps.index().state };
		if (!outcome.ok) return { kind: 'failed', note, reason: outcome.reason };
		const ids = idsOf(this.deps.mainNoteNames());
		return {
			kind: 'results',
			note,
			similar: outcome.notes.map((ranked) => this.toSimilarNote(ranked, ids)),
			newChain: planNewChain(ids),
			canSleep: kind !== 'sleeping',
			outOfDate: outcome.outOfDate,
		};
	}

	/** Calls `listener` whenever {@link state}, {@link missingKey} or {@link request} changes. Returns a function that stops it. */
	onStateChange(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	/** Takes note that settings, secrets, the lint state or the note index may have changed. */
	refresh(): void {
		if (this.state !== 'has-key') this.asked = null;
		const lint = this.deps.lintState();
		if (lint !== 'pending') this.lastLintClean = lint === 'clean';
		const { asked } = this;
		if (asked && this.isStale(asked)) asked.outcome = null;
		if (asked?.outcome?.ok && this.deps.index().outOfDate > 0) asked.outcome.outOfDate = true;
		if (asked) void this.search(asked);
		if (this.summary() !== this.told) this.tell();
	}

	/**
	 * Finds the notes similar to the one at `path`, in place of any earlier request. Waits for a pending lint, for lint
	 * issues to be fixed and for every note to be prepared. Does nothing unless the feature is on with a key.
	 */
	ask(path: string): void {
		if (this.state !== 'has-key') return;
		this.asked = { path, searching: false, outcome: null, answeredWith: null };
		this.deps.index().tryAgain();
		this.tell();
		void this.search(this.asked);
	}

	/** Makes the latest request again. Without one, goes on preparing notes if that has stopped. */
	tryAgain(): void {
		if (this.asked) this.ask(this.asked.path);
		else this.deps.index().tryAgain();
	}

	/** The notes that couldn't be prepared though the rest carry on, and why. */
	get skipped(): (NoteRef & Pick<SkippedNote, 'reason'>)[] {
		return this.deps.index().skipped.map(({ path, reason }) => ({ ...named(path), reason }));
	}

	/** Has the notes in {@link skipped} prepared after all. */
	trySkippedAgain(): void {
		this.deps.index().trySkippedAgain();
	}

	/** Puts the note asked about to sleep. */
	putToSleep(): void {
		if (this.asked) this.deps.putToSleep(this.asked.path);
	}

	/** Has the user confirm establishing the note asked about, beside the main note at `beside`, or as a new chain if that is null. */
	establish(beside: string | null): void {
		if (this.asked) this.deps.establish(this.asked.path, beside);
	}

	/** Takes note that a note was renamed or moved. */
	noteRenamed(path: string, oldPath: string): void {
		const { asked } = this;
		if (!asked) return;
		const listed = asked.outcome?.ok ? asked.outcome.notes.filter((note) => note.path === oldPath) : [];
		for (const note of listed) note.path = path;
		if (asked.path === oldPath) asked.path = path;
		else if (listed.length === 0) return;
		this.tell();
	}

	/** Searches for the notes similar to `asked`'s, if that can be done now. If not, {@link refresh} calls this again. */
	private async search(asked: Asked): Promise<void> {
		if (asked.searching || asked.outcome || this.deps.lintState() !== 'clean') return;
		const { state } = this.deps.index();
		if (state.kind === 'stopped') {
			this.finish(asked, { ok: false, reason: state.reason });
			return;
		}
		if (state.kind !== 'ready') return;
		const { path } = asked;
		asked.searching = true;
		const result = await this.deps.index().findSimilar(path);
		asked.searching = false;
		// Another request has taken its place.
		if (asked !== this.asked) return;
		if (asked.path !== path || (!result.ok && result.reason === 'interrupted')) {
			await this.search(asked);
			return;
		}
		if (!result.ok) {
			this.finish(asked, result);
			return;
		}
		const notes = result.notes.filter(({ similarity }) => similarity >= SIMILARITY_CUTOFF).slice(0, MAX_SIMILAR_NOTES);
		this.finish(asked, { ok: true, notes, outOfDate: this.deps.index().outOfDate > 0 });
	}

	private finish(asked: Asked, outcome: Outcome): void {
		asked.outcome = outcome;
		asked.answeredWith = { folders: this.deps.folders(), key: this.deps.key() };
		this.tell();
	}

	/**
	 * Whether `asked` should be answered again: other folders hold other notes, and another key may put right what
	 * failed. Edited notes only make results out of date, so they stay.
	 */
	private isStale({ outcome, answeredWith }: Asked): boolean {
		if (!outcome || !answeredWith) return false;
		return answeredWith.folders !== this.deps.folders() || (!outcome.ok && answeredWith.key !== this.deps.key());
	}

	/** What the lint state makes `asked` wait on, whether or not it has been answered, in the note index's terms. */
	private waitingOn(asked: Asked): NoteIndexState | null {
		const lint = this.deps.lintState();
		return lint === 'pending' && asked.outcome && this.lastLintClean ? null : waitingOnLint(lint);
	}

	private toSimilarNote({ path, similarity }: RankedNote, ids: ReadonlySet<string>): SimilarNote {
		const note = named(path);
		const kind = this.deps.noteKind(path);
		return {
			...note,
			strength: similarity >= STRONG_FROM ? 'strong' : 'weak',
			asleep: kind === 'sleeping',
			place: kind === 'main' ? placeBeside(note.name, ids) : null,
		};
	}

	/** Differs whenever {@link refresh} has something to tell. */
	private summary(): string {
		const { asked } = this;
		const request = asked && [this.waitingOn(asked), asked.outcome !== null, asked.outcome?.ok && asked.outcome.outOfDate];
		return JSON.stringify([this.state, this.missingKey, request]);
	}

	private tell(): void {
		this.told = this.summary();
		for (const listener of this.listeners) listener();
	}
}

function named(path: string): NoteRef {
	return { path, name: basenameOf(path) };
}
