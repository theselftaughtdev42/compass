import { describe, expect, it } from 'vitest';
import { basenameOf, affectsLint, areFoldersSame, foldersKey, isLinted, noteKind, NoteKind, pathInFolder, renamedFolderPath } from './folder-path';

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

describe('foldersKey', () => {
	it('differs whenever either folder does, even if one takes the name of the other', () => {
		const keys = [['Main', ''], ['', 'Main'], ['Main', 'Asleep'], ['Asleep', 'Main']].map(([mainNotesFolder = '', sleepingFolder = '']) =>
			foldersKey({ mainNotesFolder, sleepingFolder }),
		);
		expect(new Set(keys).size).toBe(4);
		expect(foldersKey({ mainNotesFolder: 'Main', sleepingFolder: '' })).toBe(keys[0]);
	});
});

describe('pathInFolder', () => {
	it.each([
		['Main', 'Main/3a.md'],
		['Notes/Main', 'Notes/Main/3a.md'],
		['/', '3a.md'],
	])('in %j → %j', (folder, expected) => {
		expect(pathInFolder(folder, '3a.md')).toBe(expected);
	});
});

describe('noteKind', () => {
	const arrangements: [string, { mainNotesFolder: string; sleepingFolder: string }, Record<string, NoteKind>][] = [
		[
			'separate folders',
			{ mainNotesFolder: 'Main', sleepingFolder: 'Sleeping' },
			{
				'Main/3a.md': 'main',
				'Main/No ID.md': 'main',
				'Main/Sub/3a.md': 'in-subfolder',
				'Main/image.png': 'other',
				'Main2/3a.md': 'other',
				'Sleeping/Idea.md': 'sleeping',
				'Sleeping/Sub/Deep/Idea.md': 'sleeping',
				'Sleeping/image.png': 'other',
				'Sleeping2/Idea.md': 'other',
				'Inbox/Idea.md': 'other',
				'Idea.md': 'other',
			},
		],
		[
			'Sleeping inside main',
			{ mainNotesFolder: 'Main', sleepingFolder: 'Main/Sleeping' },
			{
				'Main/3a.md': 'main',
				'Main/Sleeping/Idea.md': 'sleeping',
				'Main/Sleeping/Sub/Idea.md': 'sleeping',
				'Main/Inbox/Idea.md': 'in-subfolder',
			},
		],
		[
			'main inside Sleeping',
			{ mainNotesFolder: 'Sleeping/main', sleepingFolder: 'Sleeping' },
			{
				'Sleeping/main/3a.md': 'main',
				'Sleeping/main/drafts/3b.md': 'sleeping',
				'Sleeping/Idea.md': 'sleeping',
				'Idea.md': 'other',
			},
		],
		[
			'the same folder, as though no Sleeping folder is set',
			{ mainNotesFolder: 'Main', sleepingFolder: 'Main' },
			{ 'Main/3a.md': 'main', 'Main/Sub/3a.md': 'in-subfolder', 'Idea.md': 'other' },
		],
		[
			'the whole vault as the main notes folder',
			{ mainNotesFolder: '/', sleepingFolder: 'Sleeping' },
			{ '3a.md': 'main', 'Sleeping/Idea.md': 'sleeping', 'Inbox/Idea.md': 'in-subfolder', 'image.png': 'other' },
		],
		[
			'the whole vault as the Sleeping folder',
			{ mainNotesFolder: 'Main', sleepingFolder: '/' },
			{ 'Main/3a.md': 'main', 'Main/Sub/3a.md': 'sleeping', 'Idea.md': 'sleeping' },
		],
		[
			'the whole vault as both folders',
			{ mainNotesFolder: '/', sleepingFolder: '/' },
			{ '3a.md': 'main', 'Inbox/Idea.md': 'in-subfolder' },
		],
		[
			'no Sleeping folder',
			{ mainNotesFolder: 'Main', sleepingFolder: '' },
			{ 'Main/3a.md': 'main', 'Main/Sub/3a.md': 'in-subfolder', 'Idea.md': 'other' },
		],
		[
			'no main notes folder',
			{ mainNotesFolder: '', sleepingFolder: 'Sleeping' },
			{ 'Sleeping/Idea.md': 'sleeping', '3a.md': 'other' },
		],
		['neither folder', { mainNotesFolder: '', sleepingFolder: '' }, { '3a.md': 'other', 'Main/3a.md': 'other' }],
	];

	describe.each(arrangements)('with %s', (_, folders, kinds) => {
		it.each(Object.entries(kinds))('%j is %j', (path, kind) => {
			expect(noteKind(path, folders)).toBe(kind);
			expect(isLinted(path, folders)).toBe(kind === 'main' || kind === 'in-subfolder');
		});
	});
});

describe('areFoldersSame', () => {
	it.each([
		['Main', 'Main', true],
		['/', '/', true],
		['Main', 'Main/Sleeping', false],
		['Main', '', false],
		['', '', false],
	])('%j and %j → %j', (mainNotesFolder, sleepingFolder, expected) => {
		expect(areFoldersSame({ mainNotesFolder, sleepingFolder })).toBe(expected);
	});
});

describe('affectsLint', () => {
	it.each([
		['Notes/Main', 'Notes/Main/3a.md', true],
		['Notes/Main', 'Notes/Main/Sub/3a.md', true],
		['Notes/Main', 'Notes/Main', true],
		['Notes/Main', 'Notes', true],
		['Notes/Main', 'Note', false],
		['Notes/Main', 'Notes/Mai', false],
		['Notes/Main', 'Notes/Main2', false],
		['Notes/Main', 'Notes/Other', false],
		['Notes/Main', 'Notes/Main/image.png', false],
		['/', '3a.md', true],
		['/', 'Notes', false],
		['', 'Notes', false],
	])('with main notes folder %j, a change at %j → %j', (mainNotesFolder, path, expected) => {
		expect(affectsLint(path, { mainNotesFolder, sleepingFolder: '' })).toBe(expected);
	});
});

describe('basenameOf', () => {
	it('drops the folder and only a final .md extension', () => {
		expect(basenameOf('Main/Sub/3a-Notes.md files.md')).toBe('3a-Notes.md files');
	});
});
