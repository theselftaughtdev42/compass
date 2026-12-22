import { describe, expect, it } from 'vitest';
import { isInMainNotesFolderPath, isMainNotePath, renamedFolderPath } from './folder-path';

describe('renamedFolderPath', () => {
	it.each([
		['Main', 'Main', 'Zettels', 'Zettels'],
		['Notes/Main', 'Notes', 'Archive/Notes', 'Archive/Notes/Main'],
		['Main', 'Main2', 'Other', null],
		['Main2', 'Main', 'Other', null],
		['Main', 'Inbox', 'Later', null],
		['', 'Main', 'Other', null],
		['/', 'Main', 'Other', null],
		['', '', 'Other', null],
		['/', '/', 'Other', null],
	])('%j after %j → %j is %j', (folder, oldPath, newPath, expected) => {
		expect(renamedFolderPath(folder, oldPath, newPath)).toBe(expected);
	});
});

describe('isInMainNotesFolderPath', () => {
	it.each([
		['Main/3a.md', 'Main', true],
		['Main/Sub/3a.md', 'Main', true],
		['Main/image.png', 'Main', false],
		['Main2/3a.md', 'Main', false],
		['3a.md', '/', true],
		['Main/3a.md', '/', true],
		['Main/3a.md', '', false],
	])('%j in %j is %j', (path, folder, expected) => {
		expect(isInMainNotesFolderPath(path, folder)).toBe(expected);
	});
});

describe('isMainNotePath', () => {
	it.each([
		['Main/3a.md', 'Main', true],
		['Main/Sub/3a.md', 'Main', false],
		['Notes/Main/3a.md', 'Notes/Main', true],
		['Notes/Main/Sub/3a.md', 'Notes/Main', false],
		['Main/image.png', 'Main', false],
		['Main2/3a.md', 'Main', false],
		['Inbox/3a.md', 'Main', false],
		['3a.md', '/', true],
		['Main/3a.md', '/', false],
		['3a.md', '', false],
		['Main/3a.md', '', false],
	])('%j in %j is %j', (path, folder, expected) => {
		expect(isMainNotePath(path, folder)).toBe(expected);
	});
});
