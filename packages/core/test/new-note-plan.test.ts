import { describe, expect, it } from 'vitest';
import {
	newNoteBasename,
	newNoteHeading,
	planBranch,
	planNewChain,
	planNextNote,
	titleError,
} from 'dotted-folgezettel';

const ids = (...list: string[]) => new Set(list);

describe('planNextNote', () => {
	it('gives a last note its next note, linked back to it', () => {
		expect(planNextNote('3a-Title', ids('3', '3a'))).toEqual({ ok: true, id: '3b', previous: '3a-Title' });
	});

	it('gives a bare root the first note of its chain', () => {
		expect(planNextNote('3-Head', ids('3'))).toEqual({ ok: true, id: '3a', previous: '3-Head' });
	});

	it('refuses once the next note exists', () => {
		expect(planNextNote('3a', ids('3a', '3b'))).toEqual({ ok: false, reason: '3b already exists' });
	});

	it('refuses at the largest value', () => {
		expect(planNextNote('3zzzzzzzzzzzzzzz', ids())).toEqual({ ok: false, reason: '3zzzzzzzzzzzzzzz has no next ID' });
	});

	it.each(['Some note', '3A-Upper'])('refuses "%s", which has no valid ID', (basename) => {
		expect(planNextNote(basename, ids())).toEqual({
			ok: false,
			reason: 'Filename has no valid ID. Therefore, the next note ID cannot be determined.',
		});
	});

	it('links a next note in chain 0 back like any other', () => {
		expect(planNextNote('0a-Title', ids('0a'))).toEqual({ ok: true, id: '0b', previous: '0a-Title' });
	});
});

describe('planBranch', () => {
	it('refuses on a last note', () => {
		expect(planBranch('3a', ids('3a'))).toEqual({ ok: false, reason: 'No next note yet: add a next note instead' });
		expect(planBranch('3', ids('3'))).toEqual({ ok: false, reason: 'No next note yet: add a next note instead' });
	});

	it('starts the first branch once the next note exists', () => {
		expect(planBranch('3a-A', ids('3a', '3b'))).toEqual({ ok: true, id: '3a1', previous: '3a-A' });
	});

	it('takes the next free dotted branch', () => {
		expect(planBranch('3a', ids('3a', '3b', '3a1'))).toMatchObject({ id: '3a.1' });
		expect(planBranch('3a', ids('3a', '3b', '3a1', '3a2', '3a.1'))).toMatchObject({ id: '3a..1' });
	});

	it('branches off a bare root with a dot', () => {
		expect(planBranch('3', ids('3', '3a'))).toEqual({ ok: true, id: '3.a', previous: '3' });
		expect(planBranch('3', ids('3', '3a', '3.a'))).toMatchObject({ id: '3..a' });
	});

	it('lets a note with no next ID branch', () => {
		expect(planBranch('3a999999999999999', ids())).toMatchObject({ ok: true, id: '3a999999999999999a' });
	});

	it('refuses a filename with no valid ID', () => {
		expect(planBranch('Some note', ids())).toEqual({
			ok: false,
			reason: 'Filename has no valid ID. Therefore, the branch ID cannot be determined.',
		});
	});

	it('links a branch in chain 0 back like any other', () => {
		expect(planBranch('0a', ids('0a', '0b'))).toEqual({ ok: true, id: '0a1', previous: '0a' });
	});
});

describe('planNewChain', () => {
	it('starts after the highest root in use, never filling gaps', () => {
		expect(planNewChain(ids('1a', '4', '2b.1'))).toEqual({ ok: true, id: '5a', previous: null });
	});

	it('starts chain 0 when there are no chains', () => {
		expect(planNewChain(ids())).toEqual({ ok: true, id: '0a', previous: null });
	});

	it('starts chain 1 when only chain 0 is in use', () => {
		expect(planNewChain(ids('0a', '0b'))).toMatchObject({ id: '1a' });
		expect(planNewChain(ids('0'))).toMatchObject({ id: '1a' });
	});

	it('goes up to the largest root', () => {
		expect(planNewChain(ids('999999999999998a'))).toMatchObject({ ok: true, id: '999999999999999a' });
	});

	it('refuses once the largest root is in use', () => {
		expect(planNewChain(ids('1a', '999999999999999'))).toEqual({
			ok: false,
			reason: '999999999999999 is the largest root, so no chain can come after it',
		});
	});
});

describe('titles and content', () => {
	it('names the file <id>-<title>, or <id> with a blank title', () => {
		expect(newNoteBasename('3b', '  A title  ')).toBe('3b-A title');
		expect(newNoteBasename('3b', '   ')).toBe('3b');
	});

	it.each(['a/b', 'a:b', 'a#b', 'a^b', 'a[b', 'a]b', 'a|b', 'a"b', 'a\\b', 'a*b', 'a?b', 'a<b', 'a>b'])(
		'rejects "%s"',
		(title) => {
			expect(titleError('3b', title)).toBe(
				'A title can\'t contain any of these characters: \\ / : * ? " < > | # ^ [ ]',
			);
		},
	);

	it('accepts a title with dashes, dots and spaces', () => {
		expect(titleError('3b', ' Title - with. dash ')).toBeNull();
		expect(titleError('3b', '')).toBeNull();
	});

	it('rejects a title ending in a dot, even before trailing spaces', () => {
		expect(titleError('3b', 'Why.')).toBe("A title can't end with a dot");
		expect(titleError('3b', 'Why...  ')).toBe("A title can't end with a dot");
	});

	it('rejects a title that makes the filename, with ID, dash and .md, over 255 bytes', () => {
		// 3b- and .md take 6 bytes, leaving 249 for the title.
		expect(titleError('3b', 'x'.repeat(249))).toBeNull();
		expect(titleError('3b', 'x'.repeat(250))).toBe('This title is too long for a filename: shorten it');
		expect(titleError('3b.1', 'x'.repeat(249))).not.toBeNull();
		// é takes 2 bytes in UTF-8.
		expect(titleError('3b', 'x'.repeat(247) + 'é')).toBeNull();
		expect(titleError('3b', 'x'.repeat(248) + 'é')).not.toBeNull();
	});

	it('writes a trimmed `#` heading, or nothing for a blank or absent title', () => {
		expect(newNoteHeading(' B ')).toBe('# B\n');
		expect(newNoteHeading(null)).toBe('');
		expect(newNoteHeading(' ')).toBe('');
	});
});
