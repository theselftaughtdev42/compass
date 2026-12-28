import { describe, expect, it } from 'vitest';
import { memoryFolder } from '../tests/support/index-folder';
import { encodeEmbedding, FULL_FILE_CHARS, IndexEntry, IndexFiles } from './index-files';

/** An entry of a real one's size. */
const entry = (n: number): IndexEntry => ({
	note: `Main/${n}.md`,
	model: 'voyage-4-large',
	fingerprint: String(n),
	embedding: encodeEmbedding(Array.from({ length: 1024 }, () => n)),
});
const entries = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => entry(from + i));
const notes = (list: IndexEntry[]) => list.map(({ note }) => note).sort();

describe('IndexFiles', () => {
	it('loads nothing without files, and reads back what it saved', async () => {
		const { folder, files } = memoryFolder();
		const index = new IndexFiles(folder);
		expect(await index.load()).toEqual([]);
		await index.add([]);
		expect(files.size).toBe(0);
		await index.add(entries(0, 3));
		await index.add(entries(3, 5));
		expect(files.size).toBe(1);
		expect(await new IndexFiles(folder).load()).toEqual(entries(0, 5));
	});

	it('fills each file to about 1 MB before starting the next, under a unique name', async () => {
		const { folder, files } = memoryFolder();
		const index = new IndexFiles(folder);
		for (let i = 0; i < 400; i += 50) await index.add(entries(i, i + 50));
		await index.add(entries(400, 1000));
		const sizes = [...files.values()].map((content) => content.length);
		expect(sizes.length).toBeGreaterThan(4);
		for (const size of sizes.slice(0, -1)) {
			expect(size).toBeGreaterThanOrEqual(FULL_FILE_CHARS);
			expect(size).toBeLessThan(FULL_FILE_CHARS + 10_000);
		}
		expect(notes(await index.load())).toEqual(notes(entries(0, 1000)));
	});

	it('returns only the entries it could not save', async () => {
		const { folder } = memoryFolder();
		const index = new IndexFiles(folder);
		expect(await index.add([entry(0)])).toEqual([]);
		const working = { ...folder };
		folder.create = () => Promise.reject(new Error('locked'));
		const left = await index.add(entries(1, 400));
		const saved = await index.load();
		expect(saved.length).toBeGreaterThan(1);
		expect([...saved, ...left]).toEqual(entries(0, 400));
		Object.assign(folder, working);
		expect(await index.add(left)).toEqual([]);
		expect(await index.load()).toHaveLength(400);
	});

	it('goes on filling the last file after a restart', async () => {
		const { folder, files } = memoryFolder();
		await new IndexFiles(folder).add(entries(0, 200));
		expect(files.size).toBe(2);
		const index = new IndexFiles(folder);
		await index.load();
		await index.add([entry(200)]);
		expect(files.size).toBe(2);
		expect(notes(await index.load())).toEqual(notes(entries(0, 201)));
	});

	it('keeps entries that sync has added to the file since it was loaded', async () => {
		const { folder } = memoryFolder();
		const here = new IndexFiles(folder);
		await here.add([entry(0)]);
		const there = new IndexFiles(folder);
		await there.load();
		await there.add([entry(1)]);
		await here.add([entry(2)]);
		expect(await here.load()).toEqual(entries(0, 3));
	});

	it.each(['{"version":1,"entr', '{"version":2,"entries":[]}', 'null', ''])('leaves a file holding %j alone', async (content) => {
		const { folder, files } = memoryFolder({ 'other.json': content });
		const index = new IndexFiles(folder);
		expect(await index.load()).toEqual([]);
		await index.add([entry(0)]);
		expect(files.get('other.json')).toBe(content);
		expect(await index.load()).toEqual([entry(0)]);
	});

	it('starts another file when the one being filled is deleted or damaged', async () => {
		for (const damage of [undefined, 'oops']) {
			const { folder, files } = memoryFolder();
			const index = new IndexFiles(folder);
			await index.add([entry(0)]);
			const [name] = files.keys();
			if (damage === undefined) files.delete(name!);
			else files.set(name!, damage);
			await index.add([entry(1)]);
			expect(await index.load()).toEqual([entry(1)]);
		}
	});

	it('skips entries with parts missing', async () => {
		const { folder } = memoryFolder({ 'a.json': JSON.stringify({ version: 1, entries: [null, { note: 'x' }, entry(1)] }) });
		expect(await new IndexFiles(folder).load()).toEqual([entry(1)]);
	});
});

describe('encodeEmbedding', () => {
	it('holds each number as a little-endian 32-bit float', () => {
		const bytes = Uint8Array.from(atob(encodeEmbedding([0.5, -1.25])), (c) => c.charCodeAt(0));
		const view = new DataView(bytes.buffer);
		expect([view.byteLength, view.getFloat32(0, true), view.getFloat32(4, true)]).toEqual([8, 0.5, -1.25]);
	});
});
