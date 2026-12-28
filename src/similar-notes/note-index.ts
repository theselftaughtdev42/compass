/** The index of main notes' and sleeping notes' embeddings, kept free of `obsidian` imports so it can be tested. */
import type { LintState } from '../lint/lint-store';
import {
	EMBEDDING_MODEL,
	EmbeddingFailure,
	EmbeddingService,
	MAX_CHARS_PER_REQUEST,
	MAX_TEXTS_PER_REQUEST,
} from './embedding-service';
import { encodeEmbedding, IndexEntry } from './index-files';
import { fingerprint, noteText } from './note-text';

/** Why processing stopped: Voyage's failure, or the index files couldn't be read or saved. */
export type StopReason = EmbeddingFailure | 'index-files';

/**
 * What the index is doing:
 * - `off`: the feature is off or has no key;
 * - `waiting`: a lint is pending;
 * - `lint-issues`: it does nothing until they are fixed;
 * - `no-usable-folder`: the main notes folder isn't set or is missing;
 * - `starting`: finding out which notes need processing;
 * - `preparing`: `done` of `total` notes are in the index;
 * - `ready`: every note is;
 * - `stopped`: something failed.
 */
export type NoteIndexState =
	| { kind: 'off' | 'waiting' | 'lint-issues' | 'no-usable-folder' | 'starting' }
	| { kind: 'preparing'; done: number; total: number }
	| { kind: 'ready'; total: number }
	| { kind: 'stopped'; reason: StopReason };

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
	/** Every main note and sleeping note, as they are now. */
	notes(): NoteToIndex[];
	/** The content of the note at `path`, or null if it can't be read or is no longer a main note or sleeping note. */
	read(path: string): Promise<string | null>;
	embeddings: EmbeddingService;
	files: { load(): Promise<IndexEntry[]>; add(entries: IndexEntry[]): Promise<void> };
}

/** A text to send, and the path of the note it is from. */
interface PreparedNote {
	note: string;
	text: string;
	fingerprint: string;
}

/**
 * Embeds every note once, in the background, saving after each request. It works only while lint results are clean,
 * and looks for notes to process again each time they become so.
 */
export class NoteIndex {
	private key: string | null = null;
	private stopReason: StopReason | null = null;
	/** Fingerprints of the texts in the index files, or null until they are loaded. */
	private stored: Set<string> | null = null;
	/** The fingerprint of each non-empty note found by the latest pass, by path. Null until it has found them all. */
	private found: Map<string, string> | null = null;
	/** Whether a pass has finished since processing was last allowed. */
	private complete = false;
	/** Counts the times processing was held up, so a pass that outlives one gives way to a new pass. */
	private interruptions = 0;
	private running = false;
	private disposed = false;
	/** Fingerprints already worked out, so an unchanged note is read once. By path, with what they depend on. */
	private readonly known = new Map<string, { basis: string; fingerprint: string | null }>();
	private readonly listeners = new Set<() => void>();
	/** The state {@link listeners} were last told of. */
	private told = JSON.stringify(this.state);

	constructor(private readonly deps: NoteIndexDeps) {}

	get state(): NoteIndexState {
		if (this.key === null) return { kind: 'off' };
		if (this.stopReason) return { kind: 'stopped', reason: this.stopReason };
		switch (this.deps.lintState()) {
			case 'pending':
				return { kind: 'waiting' };
			case 'has-issues':
				return { kind: 'lint-issues' };
			case 'no-usable-folder':
				return { kind: 'no-usable-folder' };
		}
		if (!this.found) return { kind: 'starting' };
		const total = this.found.size;
		if (this.complete) return { kind: 'ready', total };
		const done = [...this.found.values()].filter((print) => this.stored?.has(print)).length;
		return { kind: 'preparing', done, total };
	}

	/** Calls `listener` whenever {@link state} changes. Returns a function that stops it. */
	onStateChange(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	/** Takes note that settings, the key or the lint state may have changed, and starts or holds up processing. */
	refresh(): void {
		if (this.disposed) return;
		const key = this.deps.key();
		if (key !== this.key) {
			this.key = key;
			// The user may have fixed what stopped it.
			this.stopReason = null;
			// Turned on again, look at the files afresh: they may have been deleted while it was off.
			if (key === null) this.stored = null;
			this.interrupt();
		} else if (!this.mayProcess()) {
			this.interrupt();
		}
		void this.run();
		this.tell();
	}

	/** Stops sending, saving and telling listeners. */
	dispose(): void {
		this.disposed = true;
		this.listeners.clear();
	}

	private mayProcess(): boolean {
		return !this.disposed && this.key !== null && this.stopReason === null && this.deps.lintState() === 'clean';
	}

	private interrupt(): void {
		this.interruptions++;
		this.complete = false;
		this.found = null;
	}

	/** Makes passes until one finishes or processing isn't allowed. Does nothing while already running. */
	private async run(): Promise<void> {
		if (this.running) return;
		this.running = true;
		try {
			while (this.mayProcess() && !this.complete) await this.pass();
		} catch {
			// Only the index files can fail: the embedding service returns its failures, and an unreadable note is null.
			this.stopReason = 'index-files';
		} finally {
			this.running = false;
		}
		this.tell();
	}

	/** Finds the notes not in the index, then embeds them a request at a time. Gives up when interrupted. */
	private async pass(): Promise<void> {
		const { interruptions } = this;
		const interrupted = () => interruptions !== this.interruptions || !this.mayProcess();

		if (!this.stored) {
			const entries = await this.deps.files.load();
			if (interrupted()) return;
			this.stored = new Set(entries.filter((entry) => entry.model === EMBEDDING_MODEL).map((entry) => entry.fingerprint));
		}

		const notes = this.deps.notes();
		const found = new Map<string, string>();
		for (const note of notes) {
			const print = await this.fingerprintOf(note);
			if (interrupted()) return;
			if (print !== null) found.set(note.path, print);
		}
		this.found = found;
		this.tell();

		const { stored } = this;
		const queue = notes.filter(({ path }) => found.has(path) && !stored.has(found.get(path) ?? ''));
		for (;;) {
			const batch = await this.nextBatch(queue);
			if (interrupted()) return;
			if (batch.length === 0) break;
			await this.embed(batch);
			if (interrupted()) return;
			this.tell();
		}
		this.complete = true;
	}

	/**
	 * Takes the notes for the next request off `queue`, leaving out any that needn't be sent after all. Each is read
	 * again now, just before it is sent, as since the pass began it may have changed or stopped being one to send.
	 */
	private async nextBatch(queue: NoteToIndex[]): Promise<PreparedNote[]> {
		const batch: PreparedNote[] = [];
		let chars = 0;
		while (batch.length < MAX_TEXTS_PER_REQUEST) {
			const note = queue[0];
			if (!note) break;
			const content = await this.deps.read(note.path);
			const text = content === null ? '' : noteText(note.title, content);
			// Left in the queue, to be read again for the next request.
			if (batch.length > 0 && chars + text.length > MAX_CHARS_PER_REQUEST) break;
			queue.shift();
			if (text === '') {
				this.found?.delete(note.path);
				continue;
			}
			const print = fingerprint(text);
			this.found?.set(note.path, print);
			if (this.stored?.has(print)) continue;
			batch.push({ note: note.path, text, fingerprint: print });
			chars += text.length;
		}
		return batch;
	}

	/** Embeds and saves `batch`, or stops processing. What has been sent is saved even if interrupted meanwhile. */
	private async embed(batch: PreparedNote[]): Promise<void> {
		const { key } = this;
		if (key === null) return;
		const result = await this.deps.embeddings.embed(
			batch.map(({ text }) => text),
			key,
		);
		if (this.disposed) return;
		if (!result.ok) {
			// With another key, or none, this failure no longer says anything.
			if (key === this.key) this.stopReason = result.reason;
			return;
		}
		await this.deps.files.add(
			batch.map(({ note, fingerprint }, i) => ({
				note,
				model: EMBEDDING_MODEL,
				fingerprint,
				embedding: encodeEmbedding(result.embeddings[i] ?? []),
			})),
		);
		for (const { fingerprint } of batch) this.stored?.add(fingerprint);
	}

	/** The fingerprint of a note's text, or null if it has none or can't be read. */
	private async fingerprintOf({ path, title, version }: NoteToIndex): Promise<string | null> {
		const basis = `${version}\n${title}`;
		const known = this.known.get(path);
		if (known?.basis === basis) return known.fingerprint;
		const content = await this.deps.read(path);
		if (content === null) return null;
		const text = noteText(title, content);
		const print = text === '' ? null : fingerprint(text);
		this.known.set(path, { basis, fingerprint: print });
		return print;
	}

	private tell(): void {
		const state = JSON.stringify(this.state);
		if (state === this.told) return;
		this.told = state;
		for (const listener of this.listeners) listener();
	}
}
