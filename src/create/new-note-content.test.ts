import { describe, expect, it } from 'vitest';
import { newNoteContent } from './new-note-content';

describe('newNoteContent', () => {
	it('writes a quoted previous link and the heading', () => {
		expect(newNoteContent('3a-A', 'B')).toBe('---\nprevious: "[[3a-A]]"\n---\n# B\n');
		expect(newNoteContent(null, null)).toBe('');
		expect(newNoteContent(null, ' ')).toBe('');
		expect(newNoteContent('3a', null)).toBe('---\nprevious: "[[3a]]"\n---\n');
	});
});
