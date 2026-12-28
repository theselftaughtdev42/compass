/** The index's files: how entries are written, and which file they go in. Free of `obsidian` imports, for tests. */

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
	/** The names of its files. None if the folder doesn't exist. */
	list(): string[];
	read(name: string): Promise<string>;
	/** Makes a file, and the folder if need be. */
	create(name: string, content: string): Promise<void>;
	/** Replaces a file's content with what `change` makes of it, in one step. False if there is no such file. */
	update(name: string, change: (content: string) => string): Promise<boolean>;
}

/** Keeps entries in files that are each filled before the next is started (ADR 0003). */
export class IndexFiles {
	/** The file being filled, or null to start another. */
	private filling: string | null = null;

	constructor(private readonly folder: IndexFolder) {}

	/** Every entry in every file. A file that isn't an index file, or is damaged, is left as it is. */
	async load(): Promise<IndexEntry[]> {
		const all: IndexEntry[] = [];
		this.filling = null;
		for (const name of this.folder.list().sort(byName)) {
			const content = await this.folder.read(name);
			const entries = parse(content);
			if (!entries) continue;
			for (const entry of entries) all.push(entry);
			if (content.length < FULL_FILE_CHARS) this.filling = name;
		}
		return all;
	}

	/** Saves `entries`, in as many files as they need. Never rejects: returns those it couldn't save. */
	async add(entries: IndexEntry[]): Promise<IndexEntry[]> {
		let rest = entries;
		try {
			while (rest.length > 0) rest = await this.addToOneFile(rest);
		} catch {
			// What is left goes back to the caller.
		}
		return rest;
	}

	/** Saves as many of `entries` as the file being filled, or a new one, has room for. Returns the rest. */
	private async addToOneFile(entries: IndexEntry[]): Promise<IndexEntry[]> {
		if (this.filling === null) {
			const name = uniqueName();
			const { content, left } = fill([], entries);
			await this.folder.create(name, content);
			if (content.length < FULL_FILE_CHARS) this.filling = name;
			return left;
		}
		let full = true;
		let left = entries;
		// From what the file holds now, not when it was loaded: sync may have changed it since.
		const found = await this.folder.update(this.filling, (content) => {
			const existing = parse(content);
			if (!existing || content.length >= FULL_FILE_CHARS) return content;
			const filled = fill(existing, entries);
			left = filled.left;
			full = filled.content.length >= FULL_FILE_CHARS;
			return filled.content;
		});
		if (!found || full) this.filling = null;
		return left;
	}
}

/** The same order on every device, whatever its language. */
function byName(a: string, b: string): number {
	if (a === b) return 0;
	return a < b ? -1 : 1;
}

/** A file's content with `existing` and as many of `more` as it takes to fill it, and those left over. */
function fill(existing: IndexEntry[], more: IndexEntry[]): { content: string; left: IndexEntry[] } {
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
	return { content: serialize(lines), left: more.slice(taken) };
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
