import { describe, expect, it } from 'vitest';
import { isMainNoteInFolder, isNoteInFolder } from 'dotted-folgezettel';

describe('isNoteInFolder', () => {
	it.each([
		['Main/3a.md', 'Main', true],
		['Main/Sub/3a.md', 'Main', true],
		['Main/image.png', 'Main', false],
		['Main2/3a.md', 'Main', false],
		['3a.md', '', true],
		['Main/3a.md', '', true],
		['image.png', '', false],
	])('%j in %j is %j', (path, folder, expected) => {
		expect(isNoteInFolder(path, folder)).toBe(expected);
	});
});

describe('isMainNoteInFolder (N5)', () => {
	it.each([
		['Main/3a.md', 'Main', true],
		['Main/Sub/3a.md', 'Main', false],
		['Notes/Main/3a.md', 'Notes/Main', true],
		['Notes/Main/Sub/3a.md', 'Notes/Main', false],
		['Main/image.png', 'Main', false],
		['Main2/3a.md', 'Main', false],
		['Inbox/3a.md', 'Main', false],
		['3a.md', '', true],
		['Main/3a.md', '', false],
		['image.png', '', false],
	])('%j in %j is %j', (path, folder, expected) => {
		expect(isMainNoteInFolder(path, folder)).toBe(expected);
	});
});
