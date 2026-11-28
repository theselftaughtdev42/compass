import { describe, expect, it } from 'vitest';
import { renamedFolderPath } from './folder-path';

describe('renamedFolderPath', () => {
	it.each([
		['Main', 'Main', 'Zettels', 'Zettels'],
		['Notes/Main', 'Notes', 'Archive/Notes', 'Archive/Notes/Main'],
		['Main', 'Main2', 'Other', null],
		['Main2', 'Main', 'Other', null],
		['Main', 'Inbox', 'Later', null],
		['', 'Main', 'Other', null],
	])('%j after %j → %j is %j', (folder, oldPath, newPath, expected) => {
		expect(renamedFolderPath(folder, oldPath, newPath)).toBe(expected);
	});
});
