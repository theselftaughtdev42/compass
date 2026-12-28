import { describe, expect, it, vi } from 'vitest';
import { memoryFolder } from '../tests/support/index-folder';
import { cosineSimilarity, decodeEmbedding, encodeEmbedding, FULL_FILE_CHARS, IndexEntry, IndexFiles } from './index-files';

/** An entry of a real one's size. */
const entry = (n: number): IndexEntry => ({
	note: `Main/${n}.md`,
	model: 'voyage-4-large',
	fingerprint: String(n),
	embedding: encodeEmbedding(Array.from({ length: 1024 }, () => n)),
});
const entries = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => entry(from + i));
/** Every entry in the folder's files. */
async function load(index: IndexFiles) {
	await index.load();
	return index.entries();
}
const notes = (list: IndexEntry[]) => list.map(({ note }) => note).sort();

describe('IndexFiles', () => {
	it('loads nothing without files, and reads back what it saved', async () => {
		const { folder, files } = memoryFolder();
		const index = new IndexFiles(folder);
		expect(await load(index)).toEqual([]);
		await index.save([]);
		expect(files.size).toBe(0);
		await index.save(entries(0, 3));
		await index.save(entries(3, 5));
		expect(files.size).toBe(1);
		expect(await load(new IndexFiles(folder))).toEqual(entries(0, 5));
	});

	it('fills each file to about 1 MB before starting the next, under a unique name', async () => {
		const { folder, files } = memoryFolder();
		const index = new IndexFiles(folder);
		for (let i = 0; i < 400; i += 50) await index.save(entries(i, i + 50));
		await index.save(entries(400, 1000));
		const sizes = [...files.values()].map((content) => content.length);
		expect(sizes.length).toBeGreaterThan(4);
		for (const size of sizes.slice(0, -1)) {
			expect(size).toBeGreaterThanOrEqual(FULL_FILE_CHARS);
			expect(size).toBeLessThan(FULL_FILE_CHARS + 10_000);
		}
		expect(notes(await load(index))).toEqual(notes(entries(0, 1000)));
	});

	it('returns only the entries it could not save', async () => {
		const { folder } = memoryFolder();
		const index = new IndexFiles(folder);
		expect(await index.save([entry(0)])).toEqual([]);
		const working = { ...folder };
		folder.create = () => Promise.reject(new Error('locked'));
		const left = await index.save(entries(1, 400));
		const saved = await load(index);
		expect(saved.length).toBeGreaterThan(1);
		expect([...saved, ...left]).toEqual(entries(0, 400));
		Object.assign(folder, working);
		expect(await index.save(left)).toEqual([]);
		expect(await load(index)).toHaveLength(400);
	});

	it('goes on filling the last file after a restart', async () => {
		const { folder, files } = memoryFolder();
		await new IndexFiles(folder).save(entries(0, 200));
		expect(files.size).toBe(2);
		const index = new IndexFiles(folder);
		await index.load();
		await index.save([entry(200)]);
		expect(files.size).toBe(2);
		expect(notes(await load(index))).toEqual(notes(entries(0, 201)));
	});

	it('keeps entries that sync has added to the file since it was loaded', async () => {
		const { folder } = memoryFolder();
		const here = new IndexFiles(folder);
		await here.save([entry(0)]);
		const there = new IndexFiles(folder);
		await there.load();
		await there.save([entry(1)]);
		await here.save([entry(2)]);
		expect(await load(here)).toEqual(entries(0, 3));
	});

	it.each(['{"version":1,"entr', '{"version":2,"entries":[]}', 'null', ''])('leaves a file holding %j alone', async (content) => {
		const { folder, files } = memoryFolder({ 'other.json': content });
		const index = new IndexFiles(folder);
		expect(await load(index)).toEqual([]);
		await index.save([entry(0)]);
		expect(files.get('other.json')).toBe(content);
		expect(await load(index)).toEqual([entry(0)]);
	});

	it('starts another file when the one being filled is deleted or damaged', async () => {
		for (const damage of [undefined, 'oops']) {
			const { folder, files } = memoryFolder();
			const index = new IndexFiles(folder);
			await index.save([entry(0)]);
			const [name] = files.keys();
			if (damage === undefined) files.delete(name!);
			else files.set(name!, damage);
			await index.save([entry(1)]);
			expect(await load(index)).toEqual([entry(1)]);
		}
	});

	it('skips entries with parts missing', async () => {
		const { folder } = memoryFolder({ 'a.json': JSON.stringify({ version: 1, entries: [null, { note: 'x' }, entry(1)] }) });
		expect(await load(new IndexFiles(folder))).toEqual([entry(1)]);
	});
});

describe('IndexFiles, replacing and tidying', () => {
	/** An entry for `note` with another text. */
	const other = (n: number, fingerprint: string): IndexEntry => ({ ...entry(n), fingerprint });
	const file = (...list: IndexEntry[]) => JSON.stringify({ version: 1, entries: list });

	it('puts an entry where its note had one, and removes any others the note had', async () => {
		const { folder, files } = memoryFolder({ 'a.json': file(entry(0), entry(1), entry(2)), 'b.json': file(entry(1), entry(3)) });
		const index = new IndexFiles(folder);
		await index.load();
		expect(await index.save([other(1, 'new'), entry(4)])).toEqual([]);
		expect(files.size).toBe(2);
		expect(await load(new IndexFiles(folder))).toEqual([entry(0), other(1, 'new'), entry(2), entry(3), entry(4)]);
		expect(index.entries()).toEqual(await load(new IndexFiles(folder)));
	});

	it('returns an entry it could not put in place of another', async () => {
		const { folder } = memoryFolder({ 'a.json': file(entry(0)) });
		const index = new IndexFiles(folder);
		await index.load();
		folder.update = async (_, change) => {
			change(file(entry(0)));
			throw new Error('locked');
		};
		expect(await index.save([other(0, 'new')])).toEqual([other(0, 'new')]);
	});

	it('reads only the files that have changed', async () => {
		const { folder, files } = memoryFolder({ 'a.json': file(entry(0)), 'b.json': file(entry(1)) });
		const index = new IndexFiles(folder);
		await index.load();
		const read = vi.spyOn(folder, 'read');
		files.set('b.json', file(entry(2)));
		expect(await load(index)).toEqual([entry(0), entry(2)]);
		expect(read.mock.calls).toEqual([['b.json']]);
		files.delete('a.json');
		expect(await load(index)).toEqual([entry(2)]);
	});

	it('removes unwanted entries, but none that sync has added since', async () => {
		const { folder, files } = memoryFolder({ 'a.json': file(entry(0), entry(1), other(2, 'old')) });
		const index = new IndexFiles(folder);
		await index.load();
		files.set('a.json', file(entry(0), entry(1), other(2, 'old'), entry(9)));
		// The text of 2 has changed, but no entry matches it yet.
		const wanted = (note: string) => ({ [entry(1).note]: '1', [entry(2).note]: 'new' })[note] ?? null;
		expect(index.isUntidy(wanted)).toBe(true);
		await index.tidy(wanted);
		expect(await load(index)).toEqual([entry(1), other(2, 'old'), entry(9)]);
	});

	it('leaves the files for the next time when it cannot tidy them', async () => {
		const { folder } = memoryFolder({ 'a.json': file(entry(0)) });
		const index = new IndexFiles(folder);
		await index.load();
		folder.update = () => Promise.reject(new Error('locked'));
		await index.tidy(() => null);
		expect(index.isUntidy(() => null)).toBe(true);
	});
});

describe('encodeEmbedding', () => {
	it('holds each number as a little-endian 32-bit float', () => {
		const bytes = Uint8Array.from(atob(encodeEmbedding([0.5, -1.25])), (c) => c.charCodeAt(0));
		const view = new DataView(bytes.buffer);
		expect([view.byteLength, view.getFloat32(0, true), view.getFloat32(4, true)]).toEqual([8, 0.5, -1.25]);
	});
});

describe('decodeEmbedding', () => {
	it('gives back what was encoded', () => {
		expect([...decodeEmbedding(encodeEmbedding([0.5, -1.25, 0]))]).toEqual([0.5, -1.25, 0]);
	});

	it('gives nothing for a damaged one', () => {
		expect(decodeEmbedding('not base64!')).toHaveLength(0);
	});
});

describe('cosineSimilarity', () => {
	it.each([
		['the same direction', [3, 4], [6, 8], 1],
		['the opposite direction', [1, 0], [-2, 0], -1],
		['a right angle', [1, 0], [0, 5], 0],
		['in between', [1, 0], [3, 4], 0.6],
		['no direction', [0, 0], [1, 1], 0],
		['different lengths, as from a damaged file', [1], [1, 1], 0],
	])('compares %s', (_, a, b, expected) => {
		expect(cosineSimilarity(new Float32Array(a), new Float32Array(b))).toBeCloseTo(expected);
	});
});
