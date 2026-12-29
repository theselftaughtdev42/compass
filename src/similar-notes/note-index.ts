/** The index of main notes' and sleeping notes' embeddings, kept free of `obsidian` imports so it can be tested. */
import type { LintState } from '../lint/lint-store';
import {
	EMBEDDING_MODEL,
	EmbeddingFailure,
	EmbeddingService,
} from './embedding-service';
import { decodeEmbedding, encodeEmbedding, IndexEntry, IndexFiles } from './index-files';
import { fingerprint, noteText } from './note-text';
import { Pacing, SAFE_BYTES } from './pacing';

/** Why processing stopped: Voyage's failure, or the index files couldn't be read or saved. */
export type StopReason = EmbeddingFailure | 'index-files';

/**
 * What the index is doing:
 * - `off`: the feature is off or has no key;
 * - `waiting`: a lint is pending;
 * - `lint-issues`: it does nothing until they are fixed;
 * - `no-usable-folder`: the main notes folder isn't set or is missing;
 * - `offline`: it goes on by itself once Voyage can be reached;
 * - `starting`: finding out which notes need processing;
 * - `preparing`: `done` of `total` notes are in the index, not counting those still being edited or synced, nor
 *   {@link NoteIndex.skipped}. `delay` says why it takes longer: requests are failing and tried again, or are kept
 *   apart as Voyage had too many;
 * - `ready`: every one of `total` notes is, and `waiting` more are to be processed once editing or sync has settled;
 * - `stopped`: something failed, and only the user can have it go on.
 */
export type NoteIndexState =
	| { kind: 'off' | 'waiting' | 'lint-issues' | 'no-usable-folder' | 'offline' | 'starting' }
	| { kind: 'preparing'; done: number; total: number; delay?: 'failing' | 'slowed' }
	| { kind: 'ready'; total: number; waiting: number }
	| { kind: 'stopped'; reason: StopReason };

/** What an index does while the lint state is `lint`, or null if that doesn't hold it up. */
export function waitingOnLint(lint: LintState): NoteIndexState | null {
	switch (lint) {
		case 'pending':
			return { kind: 'waiting' };
		case 'has-issues':
			return { kind: 'lint-issues' };
		case 'no-usable-folder':
			return { kind: 'no-usable-folder' };
		case 'clean':
			return null;
	}
}

/** A note in the index, and how close in meaning it is to the note asked about. */
export interface RankedNote {
	path: string;
	/** Cosine similarity, at most 1. */
	similarity: number;
}

/** A note left out of processing until its text changes: Voyage refused it, or it may be too long for the user's account. */
export interface SkippedNote {
	path: string;
	reason: 'text-refused' | 'too-long';
}

/**
 * Why no similar notes could be found: what stopped processing or the request, the note may be too long for what
 * Voyage lets the user's account send a minute, it couldn't be read, or processing was held up meanwhile, so it is worth asking again once {@link NoteIndex.state} is `ready`.
 */
export type SearchFailure = StopReason | 'too-long' | 'unreadable' | 'interrupted';

export type SearchResult = { ok: true; notes: RankedNote[] } | { ok: false; reason: SearchFailure };

/** How long embeddings wait to be saved while notes are first prepared, so that not every request rewrites, and syncs, a file. */
export const SAVE_EVERY_MS = 10_000;

/** The same once every note has been prepared, when changes come one at a time. */
export const SAVE_UPDATES_EVERY_MS = 60_000;

/**
 * How long a note must go unchanged before its text is sent. Entries are removed only once notes and index files
 * have gone unchanged for as long, as sync can bring an entry before its note.
 */
export const SETTLE_MS = 30_000;

/**
 * How long a note's own entry is left alone after sync brings one for another text, as the note itself may be on
 * its way. Longer than {@link SETTLE_MS}, as sync can take minutes, and waiting only leaves the note out of date.
 */
export const AWAIT_NOTE_MS = 5 * 60_000;

/** How long until a note that couldn't be read is tried again. */
export const READ_AGAIN_MS = 30_000;

/** A main note or sleeping note. */
export interface NoteToIndex {
	path: string;
	/** Without the ID. */
	title: string;
	/** Changes whenever the note's content does. */
	version: string;
}

export interface NoteIndexDeps {
	/** The user's Voyage key while the feature is on, else null. */
	key(): string | null;
	lintState(): LintState;
	/** Changes whenever the folders that decide which notes there are do. */
	scope(): string;
	/** Every main note and sleeping note, as they are now. */
	notes(): NoteToIndex[];
	/** The content of the note at `path`, or null if it can't be read or is no longer a main note or sleeping note. */
	read(path: string): Promise<string | null>;
	/** The title and content of the note at `path`, or null if it can't be read or is a main note. */
	readOther(path: string): Promise<{ title: string; content: string } | null>;
	/** Whether there is a file at `path`, whatever kind of note it is. */
	exists(path: string): boolean;
	embeddings: EmbeddingService;
	/** Tells the user that processing has stopped. Called once, until it has worked again or the key changes. */
	onStopped(reason: StopReason): void;
	files: Pick<IndexFiles, 'load' | 'entries' | 'save' | 'isUntidy' | 'tidy'>;
}

/** A text to send, and the note it is from. */
interface PreparedNote {
	note: NoteToIndex;
	text: string;
	/** In UTF-8 bytes. */
	size: number;
	fingerprint: string;
}

/** What each note's text is known to be: its fingerprint, `''` if it has no text, or null if it couldn't be read. */
type Found = Map<string, string | null>;

/** The index's entries, saved or about to be. */
class Entries {
	/** One embedding for each text, by fingerprint. */
	private readonly embeddings = new Map<string, string>();
	/** The fingerprints of each note's own entries, by path. Sync can leave a note with several. */
	private readonly owned = new Map<string, Set<string>>();

	addSaved({ note, fingerprint, embedding }: IndexEntry): void {
		this.addEmbedding(fingerprint, embedding);
		const prints = this.owned.get(note);
		if (prints) prints.add(fingerprint);
		else this.owned.set(note, new Set([fingerprint]));
	}

	/** Adds an entry that takes the place of any its note has. */
	replace({ note, fingerprint, embedding }: IndexEntry): void {
		this.addEmbedding(fingerprint, embedding);
		this.owned.set(note, new Set([fingerprint]));
	}

	/** Makes an embedding known without giving it to a note. */
	addEmbedding(fingerprint: string, embedding: string): void {
		this.embeddings.set(fingerprint, embedding);
	}

	/** Whether `note` has an entry of its own for any other text. */
	hasOther(note: string, fingerprint: string | null): boolean {
		return [...(this.owned.get(note) ?? [])].some((print) => print !== fingerprint);
	}

	/** Whether `note` has an entry of its own for the text. */
	has(note: string, fingerprint: string): boolean {
		return this.owned.get(note)?.has(fingerprint) ?? false;
	}

	/** The embedding to compare `note` by: its text's, or that of an older text if it has no entry for this one yet. */
	latestFor(note: string, fingerprint: string | null): string | undefined {
		const prints = this.owned.get(note);
		const print = fingerprint !== null && prints?.has(fingerprint) ? fingerprint : [...(prints ?? [])].pop();
		return print === undefined ? undefined : this.embeddings.get(print);
	}

	/** The text's embedding, whichever note it was made for. */
	embeddingOf(fingerprint: string): string | undefined {
		return this.embeddings.get(fingerprint);
	}
}

/**
 * Embeds every note in the background while lint results are clean, then keeps the index right as notes and
 * index files change. It works in passes. Each compares every note with the index and processes what differs, so
 * a change made while processing is held up is found by the next pass.
 */
export class NoteIndex {
	private key: string | null = null;
	private stopReason: StopReason | null = null;
	/** The reason the user was last told of. */
	private toldReason: StopReason | null = null;
	private pacing = new Pacing();
	/** Whether the latest pass left notes that are to be sent later, when {@link pacing} allows. */
	private held = false;
	/** Texts not to send again, by the note's path. */
	private readonly refused = new Map<string, { fingerprint: string; reason: SkippedNote['reason'] }>();
	/** The fingerprints of texts Voyage had too many requests for, though sent alone, that may be too long to ever fit. */
	private readonly maybeTooLong = new Set<string>();
	private scope: string | null = null;
	/** Every entry, or null until the index files are loaded. */
	private entries: Entries | null = null;
	/** Whether index files may have changed since they were loaded. */
	private filesChanged = false;
	/** When the index files will have gone unchanged for {@link SETTLE_MS}. */
	private filesSettleAt = 0;
	/** The {@link entryId} of each entry in the index files when last loaded, or saved since. */
	private inFiles = new Set<string>();
	/** Notes whose entry sync has brought or changed, by path, with when to stop waiting for the note to follow. */
	private readonly awaited = new Map<string, number>();
	/**
	 * Paths this device saw a note deleted or renamed from. Only their entries are removed: any other note that isn't
	 * here may be on another device, and not synced yet or at all.
	 */
	private readonly gone = new Set<string>();
	/** The embeddings of renamed notes' old texts, by new path, until their new ones are in the index. */
	private readonly renamed = new Map<string, string>();
	/** Entries not yet saved, by note. */
	private readonly unsaved = new Map<string, IndexEntry>();
	private saveTimer: number | null = null;
	/** Settles when all work on the files so far has finished, so that none of it overlaps. */
	private fileWork: Promise<void> = Promise.resolve();
	/** What the latest pass found. Null until one has looked at every note. */
	private found: Found | null = null;
	/** Whether a pass has finished since the feature was turned on or the folders changed. */
	private prepared = false;
	/** Whether there may be something to do that no pass has looked for. */
	private needsPass = true;
	/** Changed notes, by path, with when each will have gone unchanged for {@link SETTLE_MS}. */
	private readonly settling = new Map<string, number>();
	/** Starts the next pass once something has settled or should be tried again. */
	private wakeTimer: number | null = null;
	/** Those waiting for {@link processNow}, by the path they asked for. */
	private readonly asks = new Map<string, ((processed: boolean) => void)[]>();
	/** Whether someone has asked since the latest pass began. */
	private asked = false;
	/** Counts the times processing was held up, so a pass that outlives one gives way to a new pass. */
	private interruptions = 0;
	private running = false;
	private disposed = false;
	/** Fingerprints already worked out, so an unchanged note is read once. By path, with what they depend on. */
	private readonly known = new Map<string, { basis: string; fingerprint: string; size: number }>();
	/** The embedding of the latest text sent only because someone asked about its note. Never saved. */
	private askedText: { fingerprint: string; embedding: string } | null = null;
	private readonly listeners = new Set<() => void>();
	/** The {@link summary} {@link listeners} were last told of. */
	private told = this.summary();

	constructor(private readonly deps: NoteIndexDeps) {}

	get state(): NoteIndexState {
		if (this.key === null || this.disposed) return { kind: 'off' };
		if (this.stopReason) return { kind: 'stopped', reason: this.stopReason };
		const onLint = waitingOnLint(this.deps.lintState());
		if (onLint) return onLint;
		if (this.pacing.offline) return { kind: 'offline' };
		if (!this.found) return { kind: 'starting' };
		let done = 0;
		let due = 0;
		let waiting = 0;
		for (const [path, print] of this.found) {
			if (print === '' || this.isSkipped(path, print)) continue;
			if (this.isDone(path, print)) done++;
			else if (this.isSettling(path)) waiting++;
			else due++;
		}
		if (this.prepared && due === 0) return { kind: 'ready', total: done, waiting };
		const progress = { kind: 'preparing', done, total: done + due } as const;
		if (this.pacing.failing) return { ...progress, delay: 'failing' };
		return this.pacing.slowed ? { ...progress, delay: 'slowed' } : progress;
	}

	/** The notes left out of processing until their text changes, or {@link trySkippedAgain}. */
	get skipped(): SkippedNote[] {
		return [...this.refused].flatMap(([path, { reason }]) =>
			this.isSkipped(path, this.found?.get(path) ?? null) ? [{ path, reason }] : [],
		);
	}

	/** How many main notes and sleeping notes have text that isn't in the index yet, but will be. */
	get outOfDate(): number {
		return [...(this.found ?? [])].filter(
			([path, print]) => print !== '' && !this.isDone(path, print) && !this.isSkipped(path, print),
		).length;
	}

	/** Calls `listener` whenever {@link state} or {@link skipped} changes. Returns a function that stops it. */
	onStateChange(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	/** Takes note that settings, the key or the lint state may have changed, and starts or holds up processing. */
	refresh(): void {
		if (this.disposed) return;
		const key = this.deps.key();
		const scope = this.deps.scope();
		const keyChanged = key !== this.key;
		if (keyChanged || scope !== this.scope) {
			this.prepared = false;
			this.key = key;
			this.scope = scope;
			this.interrupt();
		} else if (!this.mayProcess()) {
			this.interrupt();
		}
		if (keyChanged) {
			// The user may have fixed what stopped it.
			this.stopReason = null;
			this.toldReason = null;
			this.pacing = new Pacing();
			this.refused.clear();
			this.maybeTooLong.clear();
			if (key === null) {
				// Turned on again, look at everything afresh: files may have been deleted while it was off.
				this.entries = null;
				this.settling.clear();
				this.renamed.clear();
				this.askedText = null;
			}
		}
		this.start();
	}

	/** Takes note of main notes or sleeping notes created, written, deleted or renamed, at each of `paths`. */
	notesChanged(...paths: string[]): void {
		for (const path of paths) {
			if (this.deps.exists(path)) this.gone.delete(path);
			else {
				this.gone.add(path);
				this.renamed.delete(path);
			}
		}
		// While off nothing else is tracked: once on, every note is looked at.
		if (this.disposed || this.key === null) return;
		for (const path of paths) this.settling.set(path, Date.now() + SETTLE_MS);
		this.needsPass = true;
		this.start();
	}

	/**
	 * Takes note that a note was renamed or moved, so that it can still be compared by its old text until its new text,
	 * which its title is part of, is in the index. {@link notesChanged} must be told too, afterwards.
	 */
	noteRenamed(path: string, oldPath: string): void {
		const embedding = this.comparable(oldPath);
		if (embedding === undefined) this.renamed.delete(path);
		else this.renamed.set(path, embedding);
	}

	/** Takes note of index files created, written or deleted, by sync, the user or this index itself. */
	indexFilesChanged(): void {
		if (this.disposed || this.key === null) return;
		this.filesChanged = true;
		this.filesSettleAt = Date.now() + SETTLE_MS;
		this.needsPass = true;
		this.start();
	}

	/**
	 * Processes the latest text of the note at `path` before any other, without waiting for editing to settle.
	 * Waits for a pending lint. Resolves with whether the note's text is in the index: not if it has none, can't
	 * be read or isn't a main note or sleeping note, nor if processing is off, stopped or on hold, as {@link state} says.
	 */
	processNow(path: string): Promise<boolean> {
		return new Promise((resolve) => {
			this.asks.set(path, [...(this.asks.get(path) ?? []), resolve]);
			this.asked = true;
			this.needsPass = true;
			this.start();
		});
	}

	/**
	 * Every other main note and sleeping note, most similar in meaning to the note at `path` first. That can be any
	 * note but a main note. One that isn't asleep is sent to Voyage for this alone, unless its text was the last one
	 * sent that way or there is nothing to compare it with. A note that is out of date is compared by its old text.
	 * A failure to send it doesn't stop background processing. One in {@link skipped} is tried again.
	 */
	async findSimilar(path: string): Promise<SearchResult> {
		this.refused.delete(path);
		// For a note outside the index too, as this looks at every changed note first.
		const isIndexed = await this.processNow(path);
		const heldUp = this.whyNotReady();
		if (heldUp) return heldUp;
		if (this.othersThan(path).length === 0) return { ok: true, notes: [] };

		let embedding = isIndexed ? this.comparable(path) : undefined;
		if (embedding === undefined) {
			const sent = await this.embedOther(path);
			if (!sent.ok) return sent;
			embedding = sent.embedding;
			const heldUpSince = this.whyNotReady();
			if (heldUpSince) return heldUpSince;
		}
		const asked = decodeEmbedding(embedding);
		// Listed again, as notes may have been renamed or deleted while the text was being sent.
		const ranked = this.othersThan(path).map((other) => ({
			path: other.path,
			similarity: cosineSimilarity(asked, decodeEmbedding(other.embedding)),
		}));
		return { ok: true, notes: ranked.sort((a, b) => b.similarity - a.similarity) };
	}

	/** Goes on processing after something stopped it, or without waiting any longer to try again after a failure. */
	tryAgain(): void {
		if (this.stopReason !== null) {
			this.stopReason = null;
			this.pacing.restart();
		} else if (this.held) this.pacing.hurry();
		else return;
		this.needsPass = true;
		this.start();
	}

	/** Processes the notes in {@link skipped} after all, going on if something stopped processing. */
	trySkippedAgain(): void {
		this.refused.clear();
		this.maybeTooLong.clear();
		if (this.stopReason !== null) return this.tryAgain();
		this.needsPass = true;
		this.start();
	}

	/** Takes note that the device is back online. */
	backOnline(): void {
		if (this.pacing.offline) this.tryAgain();
	}

	/** Stops sending and telling listeners, saving what there is so far. */
	dispose(): void {
		this.disposed = true;
		this.stopWakeTimer();
		void this.save();
		this.refuseAsks();
		this.listeners.clear();
	}

	/** Null if notes can be compared now. */
	private whyNotReady(): { ok: false; reason: SearchFailure } | null {
		const { state } = this;
		if (state.kind === 'ready') return null;
		return { ok: false, reason: state.kind === 'stopped' ? state.reason : 'interrupted' };
	}

	/** Every note but the one at `path` that has an embedding to compare, as they are now. */
	private othersThan(path: string): { path: string; embedding: string }[] {
		return this.deps.notes().flatMap((note) => {
			const embedding = note.path === path ? undefined : this.comparable(note.path);
			return embedding === undefined ? [] : [{ path: note.path, embedding }];
		});
	}

	/** The embedding to compare the note at `path` by: its text's, or that of an older text if it is out of date. */
	private comparable(path: string): string | undefined {
		const print = this.found?.get(path) ?? null;
		const renamed = this.isDone(path, print) ? undefined : this.renamed.get(path);
		return renamed ?? this.entries?.latestFor(path, print);
	}

	/** The embedding of a note outside the index, sent now unless its text is known. */
	private async embedOther(path: string): Promise<{ ok: true; embedding: string } | { ok: false; reason: SearchFailure }> {
		const note = await this.deps.readOther(path);
		if (!note) return { ok: false, reason: 'unreadable' };
		const text = noteText(note.title, note.content);
		const print = fingerprint(text);
		const known = this.embeddingOf(print);
		if (known !== undefined) return { ok: true, embedding: known };
		const refused = this.refused.get(path);
		if (refused?.fingerprint === print) return { ok: false, reason: refused.reason };
		const heldUp = this.whyNotReady();
		if (heldUp) return heldUp;
		const { key } = this;
		if (key === null) return { ok: false, reason: 'interrupted' };
		const result = await this.deps.embeddings.embed([text], key);
		// Turned off, or given another key, since: what the old one says no longer counts.
		if (this.disposed || key !== this.key) return { ok: false, reason: 'interrupted' };
		if (!result.ok) {
			const mayBeTooLong = result.reason === 'too-many-requests' && byteLength(text) > SAFE_BYTES;
			return mayBeTooLong ? { ok: false, reason: 'too-long' } : result;
		}
		this.succeeded();
		const embedding = encodeEmbedding(result.embeddings[0] ?? []);
		this.askedText = { fingerprint: print, embedding };
		return { ok: true, embedding };
	}

	/** A text's embedding if it has been sent before, whichever note it was sent for. */
	private embeddingOf(print: string): string | undefined {
		return this.entries?.embeddingOf(print) ?? (this.askedText?.fingerprint === print ? this.askedText.embedding : undefined);
	}

	private mayProcess(): boolean {
		return !this.disposed && this.key !== null && this.stopReason === null && this.deps.lintState() === 'clean';
	}

	/** Whether processing won't go on until the user does something. A pending lint soon finishes by itself. */
	private isHeldUp(): boolean {
		return !this.mayProcess() && (this.disposed || this.key === null || this.stopReason !== null || this.deps.lintState() !== 'pending');
	}

	private interrupt(): void {
		this.interruptions++;
		this.needsPass = true;
		if (!this.prepared) this.found = null;
		// Every edit of a main note makes the lint pending for a moment, which is no reason to save early.
		if (this.isHeldUp()) void this.save();
	}

	private start(): void {
		void this.run();
		this.refuseAsks();
		this.tell();
	}

	/** Makes passes until there is no more to do or processing isn't allowed. Does nothing while already running. */
	private async run(): Promise<void> {
		if (this.running) return;
		this.running = true;
		try {
			while (this.mayProcess() && this.needsPass) {
				this.needsPass = false;
				if (!(await this.pass())) this.needsPass = true;
			}
		} catch {
			// Only loading can fail: the embedding service returns its failures, and an unreadable note is null.
			this.stop('index-files');
			this.needsPass = true;
			this.entries = null;
		} finally {
			this.running = false;
		}
		// What was sent just before processing was held up.
		if (this.isHeldUp()) void this.save();
		this.wakeLater();
		this.refuseAsks();
		this.tell();
	}

	/** Stops processing until the user does something, telling them unless they know already. */
	private stop(reason: StopReason): void {
		this.stopReason = reason;
		if (this.disposed || this.key === null || reason === this.toldReason) return;
		this.toldReason = reason;
		this.deps.onStopped(reason);
	}

	/** Takes note that Voyage has embedded something. */
	private succeeded(): void {
		this.pacing.succeeded();
		this.toldReason = null;
	}

	/**
	 * Finds the notes not in the index, then embeds them a request at a time, for as long as it needn't wait before the
	 * next. False if it gave up when interrupted or a request failed.
	 */
	private async pass(): Promise<boolean> {
		const { interruptions } = this;
		this.asked = false;
		this.held = false;
		// Someone asking starts a new pass, which takes their note first.
		const interrupted = () => interruptions !== this.interruptions || this.asked || !this.mayProcess();

		if (!this.entries || this.filesChanged) await this.loadEntries();
		if (interrupted()) return false;

		const now = Date.now();
		for (const [path, settledAt] of this.settling) if (settledAt <= now) this.settling.delete(path);

		const notes = this.deps.notes();
		const found = await this.findTexts(notes, interrupted);
		if (!found) return false;
		this.found = found;
		for (const [path, until] of this.awaited) {
			const print = found.get(path);
			if (until <= now || print === undefined || !this.entries?.hasOther(path, print)) this.awaited.delete(path);
		}
		this.tell();
		this.answerAsks();

		const due = notes.filter(({ path }) => {
			const print = found.get(path);
			return print && !this.isDone(path, print) && !this.isSettling(path) && !this.isSkipped(path, print);
		});
		// Notes that may be too long for the user's account go last, so that they don't hold up the rest.
		const rank = ({ path }: NoteToIndex) => {
			if (this.asks.has(path)) return 0;
			return this.pacing.slowed && (this.known.get(path)?.size ?? 0) > SAFE_BYTES ? 2 : 1;
		};
		const queue = due.sort((a, b) => rank(a) - rank(b));
		for (;;) {
			if (queue.length > 0 && Date.now() < this.pacing.sendAt) {
				// A later pass sends the rest, and answers those who ask for one of them.
				this.held = true;
				return true;
			}
			const batch = await this.nextBatch(queue);
			if (interrupted()) return false;
			if (this.filesChanged) {
				// Another device may have embedded some of these: look again before sending them.
				queue.unshift(...batch.map(({ note }) => note));
				await this.loadEntries();
				if (interrupted()) return false;
				continue;
			}
			if (batch.length === 0) break;
			if (!(await this.embed(batch)) || interrupted()) return false;
			this.tell();
			this.answerAsks();
		}
		this.pacing.finished();
		if (!this.prepared) {
			await this.save();
			if (interrupted()) return false;
			this.prepared = true;
		} else if (this.mayTidy()) {
			if (this.deps.files.isUntidy(this.wantedEntry)) void this.save();
			else this.forgetGone();
		}
		// Whatever is left can't be processed now.
		for (const path of [...this.asks.keys()]) this.answer(path, false);
		return true;
	}

	/** What the text of each of `notes` is, giving those with a known text their own entries. Null if interrupted. */
	private async findTexts(notes: NoteToIndex[], interrupted: () => boolean): Promise<Found | null> {
		const found: Found = new Map();
		for (const note of notes) {
			const print = await this.fingerprintOf(note);
			if (interrupted()) return null;
			if (print === null && !this.isListed(note.path)) continue;
			found.set(note.path, print);
			const before = this.found?.get(note.path);
			// The note has changed here, so it is no longer an old one that sync has yet to replace.
			if (before !== undefined && before !== null && print !== null && before !== print) this.awaited.delete(note.path);
			if (print && !this.isAwaited(note.path)) this.adopt(note.path, print);
		}
		for (const path of this.known.keys()) if (!found.has(path)) this.known.delete(path);
		for (const [path, { fingerprint }] of this.refused) {
			const print = found.get(path);
			if (print !== null && print !== fingerprint) this.refused.delete(path);
		}
		return found;
	}

	/** Reads the index files that have changed. */
	private async loadEntries(): Promise<void> {
		if (!this.entries) await this.save();
		this.filesChanged = false;
		const { files } = this.deps;
		const loading = this.fileWork.then(() => files.load());
		this.fileWork = loading.catch(() => undefined);
		await loading;
		const before = this.entries;
		if (!before) this.filesSettleAt = Date.now() + SETTLE_MS;
		const entries = new Entries();
		// An embedding lost from the files, such as to a sync conflict, needn't be sent for again.
		for (const print of this.found?.values() ?? []) {
			const embedding = print ? before?.embeddingOf(print) : undefined;
			if (print && embedding !== undefined) entries.addEmbedding(print, embedding);
		}
		const inFiles = new Set<string>();
		for (const entry of files.entries()) {
			if (entry.model !== EMBEDDING_MODEL) continue;
			entries.addSaved(entry);
			const id = entryId(entry);
			inFiles.add(id);
			if (this.inFiles.has(id)) continue;
			this.awaited.set(entry.note, Date.now() + AWAIT_NOTE_MS);
			// Another device has the note. The first load says nothing of that: every entry is new to it.
			if (before) this.gone.delete(entry.note);
		}
		this.inFiles = inFiles;
		for (const entry of this.unsaved.values()) entries.replace(entry);
		this.entries = entries;
	}

	/**
	 * Takes the notes for the next request off `queue`, leaving out any that needn't be sent after all. Each is
	 * read again now, just before it is sent, as since the pass began it may have changed or stopped being one to send.
	 */
	private async nextBatch(queue: NoteToIndex[]): Promise<PreparedNote[]> {
		const batch: PreparedNote[] = [];
		let bytes = 0;
		while (batch.length < this.pacing.maxTexts) {
			const note = queue[0];
			if (!note) break;
			const content = this.isSettling(note.path) ? undefined : await this.deps.read(note.path);
			const text = typeof content === 'string' ? noteText(note.title, content) : '';
			const size = byteLength(text);
			// Left in the queue, to be read again for the next request.
			if (batch.length > 0 && bytes + size > this.pacing.maxBytes) break;
			queue.shift();
			// Being edited again: a later pass processes it.
			if (content === undefined) continue;
			if (content === null) {
				if (this.isListed(note.path)) this.found?.set(note.path, null);
				else this.found?.delete(note.path);
				continue;
			}
			const print = text === '' ? '' : fingerprint(text);
			this.found?.set(note.path, print);
			if (print === '' || this.adopt(note.path, print) || this.isSkipped(note.path, print)) continue;
			batch.push({ note, text, size, fingerprint: print });
			bytes += size;
		}
		return batch;
	}

	/** Embeds `batch`, and returns whether that worked. What has been sent is kept even if interrupted meanwhile. */
	private async embed(batch: PreparedNote[]): Promise<boolean> {
		const { key } = this;
		if (key === null) return false;
		const result = await this.deps.embeddings.embed(
			batch.map(({ text }) => text),
			key,
		);
		if (this.disposed) return false;
		if (!result.ok) {
			// With another key, or none, this failure no longer says anything.
			if (key === this.key && this.mustStop(result.reason, batch)) this.stop(result.reason);
			return false;
		}
		if (key === this.key) this.succeeded();
		batch.forEach(({ note, fingerprint }, i) => this.add(note.path, fingerprint, encodeEmbedding(result.embeddings[i] ?? [])));
		return true;
	}

	/** Whether processing must stop after `batch` failed. If not, says when to try again, or skips the note at fault. */
	private mustStop(reason: EmbeddingFailure, batch: PreparedNote[]): boolean {
		const { pacing } = this;
		const alone = batch.length === 1 ? batch[0] : undefined;
		switch (reason) {
			case 'rejected-key':
			case 'no-credit':
				return true;
			case 'offline':
				pacing.wentOffline();
				return false;
			case 'too-many-requests': {
				if (!alone || alone.size <= SAFE_BYTES) return pacing.hadTooMany(false);
				// The first time can be because of earlier requests. The next comes after a minute without any.
				if (this.maybeTooLong.has(alone.fingerprint)) this.skip(alone, 'too-long');
				else this.maybeTooLong.add(alone.fingerprint);
				return pacing.hadTooMany(true);
			}
			case 'text-refused':
				if (alone) this.skip(alone, reason);
				return pacing.wasRefused(batch.length);
			case 'other':
				return pacing.failed();
		}
	}

	private skip({ note, fingerprint }: PreparedNote, reason: SkippedNote['reason']): void {
		this.refused.set(note.path, { fingerprint, reason });
	}

	/**
	 * Whether the note at `path` has its own entry for its text. If the text is embedded already, as when the note was
	 * renamed or its entry lost, gives it one without sending it.
	 */
	private adopt(path: string, print: string): boolean {
		if (this.isDone(path, print)) return true;
		const embedding = this.embeddingOf(print);
		if (embedding === undefined) return false;
		this.add(path, print, embedding);
		return true;
	}

	/** Adds a note's entry, in place of any it has, to be saved together with others. */
	private add(note: string, fingerprint: string, embedding: string): void {
		const entry: IndexEntry = { note, model: EMBEDDING_MODEL, fingerprint, embedding };
		this.entries?.replace(entry);
		this.renamed.delete(note);
		this.unsaved.set(note, entry);
		this.saveTimer ??= window.setTimeout(() => void this.save(), this.prepared ? SAVE_UPDATES_EVERY_MS : SAVE_EVERY_MS);
	}

	/**
	 * Saves what isn't saved yet, and tidies the files if it is time. If saving fails, processing stops, and what is
	 * left is kept for the next save. The files are loaded again before processing goes on.
	 */
	private save(): Promise<void> {
		if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
		this.saveTimer = null;
		this.fileWork = this.fileWork.then(async () => {
			const entries = [...this.unsaved.values()];
			const left = entries.length === 0 ? [] : await this.deps.files.save(entries);
			for (const entry of entries) {
				if (left.includes(entry)) continue;
				this.inFiles.add(entryId(entry));
				// Unless a newer one has taken its place meanwhile.
				if (this.unsaved.get(entry.note) === entry) this.unsaved.delete(entry.note);
			}
			if (left.length > 0) {
				this.entries = null;
				this.needsPass = true;
				this.stop('index-files');
				this.refuseAsks();
				this.tell();
			} else if (this.mayTidy()) {
				await this.deps.files.tidy(this.wantedEntry);
				this.forgetGone();
			}
		});
		return this.fileWork;
	}

	/** Whether every note is processed and nothing has changed for a while, so an entry that fits no note isn't waiting for one. */
	private mayTidy(): boolean {
		if (!this.mayProcess() || !this.prepared || !this.found) return false;
		if (this.settling.size > 0 || this.filesChanged || Date.now() < this.filesSettleAt) return false;
		return [...this.found].every(([path, print]) => print === '' || this.isDone(path, print) || this.isSkipped(path, print));
	}

	/**
	 * The entry the files should have for a note. A note that is there but is no longer a main note or sleeping
	 * note keeps what it has, so that changing a folder setting and back sends nothing. So does one that isn't
	 * there but wasn't seen to go.
	 */
	private readonly wantedEntry = (path: string): string | null | undefined => {
		if (this.isAwaited(path)) return undefined;
		const print = this.found?.get(path);
		if (print) return print;
		return print === '' || (this.gone.has(path) && !this.deps.exists(path)) ? null : undefined;
	};

	/** Forgets the notes that are gone and have no entry left, so that one made again elsewhere keeps its new entry. */
	private forgetGone(): void {
		const left = new Set([...this.deps.files.entries().map(({ note }) => note), ...this.unsaved.keys()]);
		for (const path of this.gone) if (!left.has(path)) this.gone.delete(path);
	}

	/** Starts another pass when the next request may be sent, the next note settles or is no longer awaited, or it is time to read a note again or tidy the files. */
	private wakeLater(): void {
		this.stopWakeTimer();
		// Held up: the pass made once it goes on sees to the rest.
		if (!this.mayProcess() || !this.found) return;
		const now = Date.now();
		const times = [...this.settling.values(), ...this.awaited.values()];
		if (this.held) times.push(this.pacing.sendAt);
		if ([...this.found.values()].includes(null)) times.push(now + READ_AGAIN_MS);
		if (now < this.filesSettleAt && this.deps.files.isUntidy(this.wantedEntry)) times.push(this.filesSettleAt);
		const next = times.reduce((a, b) => Math.min(a, b), Infinity);
		if (next === Infinity) return;
		this.wakeTimer = window.setTimeout(() => {
			this.wakeTimer = null;
			this.needsPass = true;
			this.start();
		}, Math.max(0, next - now));
	}

	private stopWakeTimer(): void {
		if (this.wakeTimer !== null) window.clearTimeout(this.wakeTimer);
		this.wakeTimer = null;
	}

	/** The fingerprint of a note's text, `''` if it has none, or null if it can't be read. */
	private async fingerprintOf({ path, title, version }: NoteToIndex): Promise<string | null> {
		const basis = `${version}\n${title}`;
		const known = this.known.get(path);
		if (known?.basis === basis) return known.fingerprint;
		const content = await this.deps.read(path);
		if (content === null) return null;
		const text = noteText(title, content);
		const print = text === '' ? '' : fingerprint(text);
		this.known.set(path, { basis, fingerprint: print, size: byteLength(text) });
		return print;
	}

	private isDone(path: string, print: string | null): boolean {
		return print !== null && (this.entries?.has(path, print) ?? false);
	}

	/** Whether the note's text is one not to send again. */
	private isSkipped(path: string, print: string | null): boolean {
		return print !== null && this.refused.get(path)?.fingerprint === print;
	}

	/** Whether the note's text is left for now, as it is still being edited or synced and no one has asked for it. */
	private isSettling(path: string): boolean {
		return (this.settling.has(path) && !this.asks.has(path)) || this.isAwaited(path);
	}

	/** Whether the note may be an old one that sync has yet to replace, and no one has asked for it. */
	private isAwaited(path: string): boolean {
		return (this.awaited.get(path) ?? 0) > Date.now() && !this.asks.has(path);
	}

	/** Whether the note at `path` is still a main note or sleeping note. */
	private isListed(path: string): boolean {
		return this.deps.notes().some((note) => note.path === path);
	}

	/** Answers those who asked for a note that the running pass has found to be in the index. */
	private answerAsks(): void {
		for (const path of [...this.asks.keys()]) {
			if (this.isDone(path, this.found?.get(path) ?? null)) this.answer(path, true);
		}
	}

	/** Answers everyone waiting, if processing won't go on by itself. */
	private refuseAsks(): void {
		if (this.isHeldUp()) for (const path of [...this.asks.keys()]) this.answer(path, false);
	}

	private answer(path: string, processed: boolean): void {
		const waiting = this.asks.get(path) ?? [];
		this.asks.delete(path);
		for (const resolve of waiting) resolve(processed);
	}

	/** Differs whenever {@link listeners} have something to be told of. */
	private summary(): string {
		return JSON.stringify([this.state, this.skipped]);
	}

	private tell(): void {
		const state = this.summary();
		if (state === this.told) return;
		this.told = state;
		for (const listener of this.listeners) listener();
	}
}

/** The size of `text` in UTF-8. */
function byteLength(text: string): number {
	return new TextEncoder().encode(text).length;
}

/** Tells apart entries that differ in note or text. */
function entryId({ note, fingerprint }: IndexEntry): string {
	return `${fingerprint} ${note}`;
}

/** How close two embeddings are in direction, from -1 to 1. 0 if either has no direction or they can't be compared. */
export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
	if (a.length !== b.length) return 0;
	let dot = 0;
	let aa = 0;
	let bb = 0;
	for (let i = 0; i < a.length; i++) {
		const x = a[i] ?? 0;
		const y = b[i] ?? 0;
		dot += x * y;
		aa += x * x;
		bb += y * y;
	}
	return aa === 0 || bb === 0 ? 0 : dot / Math.sqrt(aa * bb);
}
