import { describe, expect, it } from 'vitest';
import { fingerprint, MAX_TEXT_CHARS, noteText } from './note-text';

describe('noteText', () => {
	it('is the title, a blank line, then the body without properties', () => {
		expect(noteText('Idea', '---\nprevious: "[[1a]]"\n---\n\n# Idea\n\nBody\n')).toBe('Idea\n\n# Idea\n\nBody');
		expect(noteText('Idea', '\uFEFF---\r\ntags: x\r\n---\r\nBody')).toBe('Idea\n\nBody');
		expect(noteText('Idea', '---\n---\nBody')).toBe('Idea\n\nBody');
	});

	it('keeps a horizontal rule that is not the start of properties', () => {
		expect(noteText('Idea', 'One\n\n---\n\nTwo\n\n---\n')).toBe('Idea\n\nOne\n\n---\n\nTwo\n\n---');
		expect(noteText('Idea', '---\nnever closed')).toBe('Idea\n\n---\nnever closed');
	});

	it('is only the title or the body when there is no other, and empty with neither', () => {
		expect(noteText('Idea', '---\na: 1\n---\n')).toBe('Idea');
		expect(noteText('', 'Body')).toBe('Body');
		expect(noteText('', ' \n')).toBe('');
	});

	it('is cut to fit, never through a character', () => {
		expect(noteText('T', 'x'.repeat(40_000))).toHaveLength(MAX_TEXT_CHARS);
		const cut = noteText('T', 'x'.repeat(MAX_TEXT_CHARS - 4) + '😀');
		expect(cut).toHaveLength(MAX_TEXT_CHARS - 1);
		expect(cut.endsWith('x')).toBe(true);
	});
});

describe('fingerprint', () => {
	it('is the same for the same text and differs for another', () => {
		expect(fingerprint('Idea\n\nBody')).toBe(fingerprint('Idea\n\nBody'));
		const prints = new Set(Array.from({ length: 5000 }, (_, i) => fingerprint(`Idea ${i}`)));
		expect(prints.size).toBe(5000);
	});

	it('never changes between versions, or every note would be processed again', () => {
		expect(fingerprint('Idea\n\nBody')).toBe('14d7c573c75497');
	});
});
