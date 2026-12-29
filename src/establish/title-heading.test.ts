import { DEFAULT_LINT_OPTIONS, LintOptions } from 'dotted-folgezettel';
import { describe, expect, it } from 'vitest';
import { withTitleHeading } from './title-heading';

const PROPERTIES = '---\ntags: x\n---\n';

/** The text of a note with `properties` and `body` once established as `basename`, its heading being the first line of `body` starting with `#`. */
function headed(body: string, options: Partial<LintOptions> = {}, { basename = '1c-New', properties = '' } = {}): string {
	const text = properties + body;
	const match = /^(#+) ?(.*)$/m.exec(body);
	const start = properties.length + (match?.index ?? 0);
	const heading = match && { text: match[2]!, level: match[1]!.length, start, end: start + match[0].length };
	return withTitleHeading({ text, contentStart: properties.length, heading }, basename, {
		...DEFAULT_LINT_OPTIONS,
		titleHeading: 'required',
		...options,
	});
}

describe('withTitleHeading', () => {
	it('leaves the text alone with the check off, or when the heading already passes', () => {
		expect(headed('# Old\n', { titleHeading: 'off' })).toBe('# Old\n');
		expect(headed('Text\n', { titleHeading: 'if-present' })).toBe('Text\n');
		expect(headed('## Old\n', { titleHeading: 'if-present' })).toBe('## Old\n');
		expect(headed('# New\n')).toBe('# New\n');
		expect(headed('# 1c-New\n', { allowIdInHeading: true })).toBe('# 1c-New\n');
		expect(headed('Text\n', {}, { basename: '1c' })).toBe('Text\n');
	});

	it('corrects the heading that counts where it is, keeping its level', () => {
		expect(headed('Intro\n\n# Old\n\nText\n', { titleHeading: 'if-present' }, { properties: PROPERTIES })).toBe(
			`${PROPERTIES}Intro\n\n# New\n\nText\n`,
		);
		expect(headed('## Old\nText', { onlyCountH1Headings: false })).toBe('## New\nText');
		expect(headed('# 1c-New\n')).toBe('# New\n');
		expect(headed('# Old\n', { allowIdInHeading: true }, { basename: '1c' })).toBe('# 1c\n');
	});

	it('adds a heading above the text if none counts and one is required', () => {
		expect(headed('')).toBe('# New\n');
		expect(headed('Text\n')).toBe('# New\n\nText\n');
		expect(headed('\nText\n', {}, { properties: PROPERTIES })).toBe(`${PROPERTIES}# New\n\nText\n`);
		expect(headed('## Part\n')).toBe('# New\n\n## Part\n');
		expect(headed('', {}, { properties: '---\ntags: x\n---' })).toBe('---\ntags: x\n---\n# New\n');
	});

	it('refuses to delete a heading, or to change one that has moved', () => {
		expect(() => headed('# Old\n', {}, { basename: '1c' })).toThrow('needs it to have a title');
		const heading = { text: 'Old', level: 1, start: 0, end: 5 };
		const options: LintOptions = { ...DEFAULT_LINT_OPTIONS, titleHeading: 'required' };
		expect(() => withTitleHeading({ text: 'Text\n# Old', contentStart: 0, heading }, '1c-New', options)).toThrow('try again');
	});
});
