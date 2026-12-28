/** The index of main notes' and sleeping notes' embeddings, kept free of `obsidian` imports so it can be tested. */
import type { LintState } from '../lint/lint-store';
import {
	EMBEDDING_MODEL,
	EmbeddingFailure,
	EmbeddingService,
	MAX_BYTES_PER_REQUEST,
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

/** How long embeddings wait to be saved, so that a run of requests doesn't rewrite, and sync, a file each time. */
export const SAVE_EVERY_MS = 10_000;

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
	embeddings: EmbeddingService;
	files: { load(): Promise<IndexEntry[]>; add(entries: IndexEntry[]): Promise<IndexEntry[]> };
}

/** A text to send, and the path of the note it is from. */
interface PreparedNote {
	note: string;
	text: string;
	fingerprint: string;
}

/** The index's entries, saved or about to be. */
class Entries {
	/** One embedding for each text, by fingerprint. */
	private readonly embeddings = new Map<string, string>();
	private readonly owned = new Set<string>();

	add({ note, fingerprint, embedding }: IndexEntry): void {
		this.embeddings.set(fingerprint, embedding);
		this.owned.add(`${fingerprint} ${note}`);
	}

	/** Whether `note` has an entry of its own for the text. */
	has(note: string, fingerprint: string): boolean {
		return this.owned.has(`${fingerprint} ${note}`);
	}

	/** The text's embedding, whichever note it was made for. */
	embeddingOf(fingerprint: string): string | undefined {
		return this.embeddings.get(fingerprint);
	}
}

/**
 * Embeds every note once, in the background, while lint results are clean. Once every note is done it looks for no
 * more changes until it is turned off and on, the folders change or Obsidian restarts.
 */
export class NoteIndex {
	private key: string | null = null;
	private stopReason: StopReason | null = null;
	private scope: string | null = null;
	/** Every entry, or null until the index files are loaded. */
	private entries: Entries | null = null;
	/** Entries not yet saved. */
	private unsaved: IndexEntry[] = [];
	private saveTimer: number | null = null;
	/** Settles when every save so far has finished, so that saves never overlap. */
	private saving: Promise<void> = Promise.resolve();
	/** The fingerprint of each non-empty note found by the latest pass, by path. Null until it has found them all. */
	private found: Map<string, string> | null = null;
	/** Whether a pass has finished, so there is no more to do. */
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
		const done = [...this.found].filter(([path, print]) => this.entries?.has(path, print)).length;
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
		const scope = this.deps.scope();
		if (key !== this.key || scope !== this.scope) this.complete = false;
		this.scope = scope;
		if (key !== this.key) {
			this.key = key;
			// The user may have fixed what stopped it.
			this.stopReason = null;
			// Turned on again, look at the files afresh: they may have been deleted while it was off.
			if (key === null) this.entries = null;
			this.interrupt();
		} else if (!this.mayProcess()) {
			this.interrupt();
		}
		void this.run();
		this.tell();
	}

	/** Stops sending and telling listeners, saving what there is so far. */
	dispose(): void {
		this.disposed = true;
		void this.save();
		this.listeners.clear();
	}

	private mayProcess(): boolean {
		return !this.disposed && this.key !== null && this.stopReason === null && this.deps.lintState() === 'clean';
	}

	private interrupt(): void {
		this.interruptions++;
		if (!this.complete) this.found = null;
		void this.save();
	}

	/** Makes passes until one finishes or processing isn't allowed. Does nothing while already running. */
	private async run(): Promise<void> {
		if (this.running) return;
		this.running = true;
		try {
			for (;;) {
				while (this.mayProcess() && !this.complete) await this.pass();
				await this.save();
				// Saving takes time, in which processing may have been allowed again.
				if (!this.mayProcess() || this.complete) break;
			}
		} catch {
			// Only loading can fail: the embedding service returns its failures, and an unreadable note is null.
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

		if (!this.entries) {
			// Or what is still being saved would be missing from the files.
			await this.save();
			const saved = await this.deps.files.load();
			if (interrupted()) return;
			this.entries = new Entries();
			for (const entry of saved) if (entry.model === EMBEDDING_MODEL) this.entries.add(entry);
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

		const { entries } = this;
		const queue = notes.filter(({ path }) => {
			const print = found.get(path);
			return print !== undefined && !entries.has(path, print);
		});
		for (;;) {
			const batch = await this.nextBatch(queue);
			if (interrupted()) return;
			if (batch.length === 0) break;
			await this.embed(batch);
			if (interrupted()) return;
			this.tell();
		}
		await this.save();
		if (interrupted()) return;
		this.complete = true;
	}

	/**
	 * Takes the notes for the next request off `queue`, leaving out any that needn't be sent after all. A
	 * note whose text is embedded already, such as one that was renamed, gets its own entry without sending it. Each is read
	 * again now, just before it is sent, as since the pass began it may have changed or stopped being one to send.
	 */
	private async nextBatch(queue: NoteToIndex[]): Promise<PreparedNote[]> {
		const batch: PreparedNote[] = [];
		let bytes = 0;
		while (batch.length < MAX_TEXTS_PER_REQUEST) {
			const note = queue[0];
			if (!note) break;
			const content = await this.deps.read(note.path);
			const text = content === null ? '' : noteText(note.title, content);
			const size = new TextEncoder().encode(text).length;
			// Left in the queue, to be read again for the next request.
			if (batch.length > 0 && bytes + size > MAX_BYTES_PER_REQUEST) break;
			queue.shift();
			if (text === '') {
				this.found?.delete(note.path);
				continue;
			}
			const print = fingerprint(text);
			this.found?.set(note.path, print);
			if (this.entries?.has(note.path, print)) continue;
			const embedding = this.entries?.embeddingOf(print);
			if (embedding !== undefined) {
				this.add({ note: note.path, model: EMBEDDING_MODEL, fingerprint: print, embedding });
				continue;
			}
			batch.push({ note: note.path, text, fingerprint: print });
			bytes += size;
		}
		return batch;
	}

	/** Embeds `batch`, or stops processing. What has been sent is kept even if interrupted meanwhile. */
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
		batch.forEach(({ note, fingerprint }, i) =>
			this.add({ note, model: EMBEDDING_MODEL, fingerprint, embedding: encodeEmbedding(result.embeddings[i] ?? []) }),
		);
	}

	/** Adds an entry, to be saved within {@link SAVE_EVERY_MS}. */
	private add(entry: IndexEntry): void {
		this.entries?.add(entry);
		this.unsaved.push(entry);
		this.saveTimer ??= window.setTimeout(() => void this.save(), SAVE_EVERY_MS);
	}

	/**
	 * Saves what isn't saved yet. If that fails, processing stops, and what is left is kept for the next save.
	 * The files are loaded again before processing goes on.
	 */
	private save(): Promise<void> {
		if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
		this.saveTimer = null;
		const entries = this.unsaved;
		this.unsaved = [];
		if (entries.length === 0) return this.saving;
		this.saving = this.saving
			.then(() => this.deps.files.add(entries))
			.then((left) => {
				if (left.length === 0) return;
				this.unsaved = [...left, ...this.unsaved];
				this.entries = null;
				this.stopReason = 'index-files';
				this.tell();
			});
		return this.saving;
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
