/** The index's files: how entries are written, and which file they go in. Free of `obsidian` imports, for tests. */
import { EMBEDDING_MODEL } from './embedding-service';

/** The size, in characters, at which a file is full and the next is started. */
export const FULL_FILE_CHARS = 1_000_000;

const FORMAT_VERSION = 1;

/** One note's embedding. */
export interface IndexEntry {
	/** The note's path when it was embedded. */
	note: string;
	/** The model that made the embedding. */
	model: string;
	/** The fingerprint of the text embedded. */
	fingerprint: string;
	/** The embedding, from {@link encodeEmbedding}. */
	embedding: string;
}

/** The folder the files are in. */
export interface IndexFolder {
	/** Its files, each with a version that changes whenever its content does. None if the folder doesn't exist. */
	list(): { name: string; version: string }[];
	read(name: string): Promise<string>;
	/** Makes a file, and the folder if need be. */
	create(name: string, content: string): Promise<void>;
	/** Replaces a file's content with what `change` makes of it, in one step. False if there is no such file. */
	update(name: string, change: (content: string) => string): Promise<boolean>;
}

/**
 * The fingerprint a note's entry should have, null if the note should have none, or undefined to leave its
 * entries as they are.
 */
export type WantedEntry = (note: string) => string | null | undefined;

/** What a file held when last read or written. */
interface LoadedFile {
	/** Its version when it was read, or null if it was written since, so it is read again. */
	version: string | null;
	/** Its entries, or null if it isn't an index file this version can read, which is left as it is. */
	entries: IndexEntry[] | null;
	size: number;
}

/**
 * Keeps entries in files that are each filled before the next is started (ADR 0003). Sync can change the files
 * at any time, so a change is made to what a file holds then, not to what it held when loaded.
 */
export class IndexFiles {
	private readonly files = new Map<string, LoadedFile>();

	constructor(private readonly folder: IndexFolder) {}

	/** Reads the files that are new or have changed since they were last read. */
	async load(): Promise<void> {
		const listed = this.folder.list();
		const names = new Set(listed.map(({ name }) => name));
		for (const name of this.files.keys()) if (!names.has(name)) this.files.delete(name);
		for (const { name, version } of listed) {
			if (this.files.get(name)?.version === version) continue;
			const content = await this.folder.read(name);
			this.files.set(name, { version, entries: parse(content), size: content.length });
		}
	}

	/** Every entry in every file, in the same order on every device. */
	entries(): IndexEntry[] {
		return this.sorted().flatMap(([, { entries }]) => entries ?? []);
	}

	/**
	 * Saves `entries`, at most one for each note, each in place of any its note has. The rest go in as many files
	 * as they need. Never rejects: returns those it couldn't save.
	 */
	async save(entries: IndexEntry[]): Promise<IndexEntry[]> {
		const byNote = new Map(entries.map((entry) => [entry.note, entry]));
		const left = new Map(byNote);
		try {
			for (const [name, file] of this.sorted()) {
				if (!file.entries?.some(({ note }) => byNote.has(note))) continue;
				let placed = new Set<string>();
				await this.rewrite(name, (existing) => {
					placed = new Set();
					return existing.flatMap((old) => {
						const entry = byNote.get(old.note);
						if (!entry) return [old];
						if (!left.has(old.note) || placed.has(old.note)) return [];
						placed.add(old.note);
						return [entry];
					});
				});
				for (const note of placed) left.delete(note);
			}
			let rest = [...left.values()];
			while (rest.length > 0) {
				const before = rest;
				rest = await this.addToOneFile(rest);
				for (const { note } of before.slice(0, before.length - rest.length)) left.delete(note);
			}
		} catch {
			// What is left goes back to the caller.
		}
		return [...left.values()];
	}

	/** Whether {@link tidy} would remove anything. */
	isUntidy(wanted: WantedEntry): boolean {
		return this.unwanted(wanted).size > 0;
	}

	/**
	 * Removes the entries of notes that should have none, and leaves one where a note has several, if one is
	 * the one wanted. Never rejects: what it couldn't remove stays until the next time.
	 */
	async tidy(wanted: WantedEntry): Promise<void> {
		try {
			for (const [name, unwanted] of this.unwanted(wanted)) {
				await this.rewrite(name, (existing) => {
					const seen = new Set<string>();
					return existing.filter((entry) => {
						const id = idOf(entry);
						if (unwanted.has(id) || seen.has(id)) return false;
						seen.add(id);
						return true;
					});
				});
			}
		} catch {
			// Left for the next time.
		}
	}

	/** By file, the IDs of the entries to remove. A file that only holds the same entry twice has an empty set. */
	private unwanted(wanted: WantedEntry): Map<string, Set<string>> {
		const files = this.sorted();
		/** The file that keeps each wanted entry: the first, so that every device keeps the same one. */
		const keptIn = new Map<string, string>();
		const isWanted = (entry: IndexEntry) => entry.model === EMBEDDING_MODEL && entry.fingerprint === wanted(entry.note);
		for (const [name, { entries }] of files) {
			for (const entry of entries ?? []) if (isWanted(entry) && !keptIn.has(entry.note)) keptIn.set(entry.note, name);
		}
		const unwanted = new Map<string, Set<string>>();
		for (const [name, { entries }] of files) {
			const remove = new Set<string>();
			const seen = new Set<string>();
			let twice = false;
			for (const entry of entries ?? []) {
				const id = idOf(entry);
				if (seen.has(id)) twice = true;
				seen.add(id);
				const keeper = keptIn.get(entry.note);
				const replaced = keeper !== undefined && (keeper !== name || !isWanted(entry));
				if (replaced || wanted(entry.note) === null) remove.add(id);
			}
			if (twice || remove.size > 0) unwanted.set(name, remove);
		}
		return unwanted;
	}

	/** Saves as many of `entries` as the file being filled, or a new one, has room for. Returns the rest. */
	private async addToOneFile(entries: IndexEntry[]): Promise<IndexEntry[]> {
		const filling = this.sorted().filter(([, file]) => file.entries && file.size < FULL_FILE_CHARS).pop()?.[0];
		if (filling === undefined) {
			const name = uniqueName();
			const { content, all, left } = fill([], entries);
			await this.folder.create(name, content);
			this.files.set(name, { version: null, entries: all, size: content.length });
			return left;
		}
		let left = entries;
		await this.rewrite(filling, (existing, size) => {
			left = entries;
			if (size >= FULL_FILE_CHARS) return existing;
			const filled = fill(existing, entries);
			left = filled.left;
			return filled.all;
		});
		return left;
	}

	/** Changes a file's entries. Does nothing if it is gone or can't be read as an index file any more. */
	private async rewrite(name: string, change: (existing: IndexEntry[], size: number) => IndexEntry[]): Promise<void> {
		let file: LoadedFile = { version: null, entries: null, size: 0 };
		const found = await this.folder.update(name, (content) => {
			const existing = parse(content);
			const entries = existing && change(existing, content.length);
			const written = entries === existing || !entries ? content : serialize(entries.map((entry) => JSON.stringify(entry)));
			file = { version: null, entries, size: written.length };
			return written;
		});
		if (found) this.files.set(name, file);
		else this.files.delete(name);
	}

	private sorted(): [string, LoadedFile][] {
		return [...this.files].sort(([a], [b]) => byName(a, b));
	}
}

/** Tells apart entries that differ in note, model or text. */
function idOf({ note, model, fingerprint }: IndexEntry): string {
	return `${fingerprint} ${model} ${note}`;
}

/** The same order on every device, whatever its language. */
function byName(a: string, b: string): number {
	if (a === b) return 0;
	return a < b ? -1 : 1;
}

/** A file's content and entries with `existing` and as many of `more` as it takes to fill it, and those left over. */
function fill(existing: IndexEntry[], more: IndexEntry[]): { content: string; all: IndexEntry[]; left: IndexEntry[] } {
	const lines = existing.map((entry) => JSON.stringify(entry));
	let size = serialize(lines).length;
	let taken = 0;
	for (const entry of more) {
		if (size >= FULL_FILE_CHARS) break;
		const line = JSON.stringify(entry);
		lines.push(line);
		// The line, and the comma and line break that part it from the last.
		size += line.length + 2;
		taken++;
	}
	return { content: serialize(lines), all: [...existing, ...more.slice(0, taken)], left: more.slice(taken) };
}

/** One entry a line, which keeps the file readable. */
function serialize(lines: string[]): string {
	return `{"version":${FORMAT_VERSION},"entries":[\n${lines.join(',\n')}\n]}\n`;
}

/** The entries in a file's content, or null if it isn't an index file this version can read. */
function parse(content: string): IndexEntry[] | null {
	let file: unknown;
	try {
		file = JSON.parse(content);
	} catch {
		return null;
	}
	const { version, entries } = (file ?? {}) as { version?: unknown; entries?: unknown };
	if (version !== FORMAT_VERSION || !Array.isArray(entries)) return null;
	return entries.filter(isEntry);
}

function isEntry(value: unknown): value is IndexEntry {
	const entry = (value ?? {}) as Record<keyof IndexEntry, unknown>;
	return [entry.note, entry.model, entry.fingerprint, entry.embedding].every((field) => typeof field === 'string');
}

/** Unique, so that two devices that are both offline never make the same file. */
function uniqueName(): string {
	const random = Array.from(crypto.getRandomValues(new Uint8Array(6)), (byte) => byte.toString(16).padStart(2, '0'));
	return `embeddings-${Date.now()}-${random.join('')}.json`;
}

/** An embedding as Base64 of its little-endian 32-bit floats: about a third of its size as JSON numbers. */
export function encodeEmbedding(embedding: number[]): string {
	const view = new DataView(new ArrayBuffer(embedding.length * 4));
	embedding.forEach((value, i) => view.setFloat32(i * 4, value, true));
	let binary = '';
	for (let i = 0; i < view.byteLength; i++) binary += String.fromCharCode(view.getUint8(i));
	return btoa(binary);
}

/** The numbers in an embedding from {@link encodeEmbedding}. None if it is damaged. */
export function decodeEmbedding(encoded: string): Float32Array {
	let binary: string;
	try {
		binary = atob(encoded);
	} catch {
		return new Float32Array();
	}
	const view = new DataView(new ArrayBuffer(binary.length));
	for (let i = 0; i < binary.length; i++) view.setUint8(i, binary.charCodeAt(i));
	const embedding = new Float32Array(Math.floor(binary.length / 4));
	for (let i = 0; i < embedding.length; i++) embedding[i] = view.getFloat32(i * 4, true);
	return embedding;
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
