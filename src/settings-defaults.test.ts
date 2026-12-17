import { describe, expect, it } from 'vitest';
import { lintOptionsFrom } from './settings-defaults';
import { DEFAULT_LINT_OPTIONS } from './rules/title-heading';

describe('lintOptionsFrom', () => {
	it('gives the defaults with no saved data', () => {
		expect(lintOptionsFrom(null)).toEqual(DEFAULT_LINT_OPTIONS);
		expect(lintOptionsFrom(undefined)).toEqual(DEFAULT_LINT_OPTIONS);
		expect(lintOptionsFrom({})).toEqual(DEFAULT_LINT_OPTIONS);
	});

	it('keeps valid saved values', () => {
		expect(
			lintOptionsFrom({ titleHeading: 'required', onlyCountH1Headings: false, allowIdInHeading: true }),
		).toEqual({ titleHeading: 'required', onlyCountH1Headings: false, allowIdInHeading: true });
		expect(lintOptionsFrom({ titleHeading: 'if-present' }).titleHeading).toBe('if-present');
	});

	it('falls back to the default for each invalid value', () => {
		expect(
			lintOptionsFrom({ titleHeading: 'always', onlyCountH1Headings: 'no', allowIdInHeading: 'yes' }),
		).toEqual(DEFAULT_LINT_OPTIONS);
		expect(lintOptionsFrom({ titleHeading: 1, onlyCountH1Headings: 0, allowIdInHeading: 1 })).toEqual(
			DEFAULT_LINT_OPTIONS,
		);
	});

	it('keeps onlyCountH1Headings true unless it is exactly false', () => {
		expect(lintOptionsFrom({}).onlyCountH1Headings).toBe(true);
		expect(lintOptionsFrom({ onlyCountH1Headings: 'no' }).onlyCountH1Headings).toBe(true);
		expect(lintOptionsFrom({ onlyCountH1Headings: 0 }).onlyCountH1Headings).toBe(true);
		expect(lintOptionsFrom({ onlyCountH1Headings: false }).onlyCountH1Headings).toBe(false);
	});

	it('keeps allowIdInHeading false unless it is exactly true', () => {
		expect(lintOptionsFrom({}).allowIdInHeading).toBe(false);
		expect(lintOptionsFrom({ allowIdInHeading: 'yes' }).allowIdInHeading).toBe(false);
		expect(lintOptionsFrom({ allowIdInHeading: 1 }).allowIdInHeading).toBe(false);
		expect(lintOptionsFrom({ allowIdInHeading: true }).allowIdInHeading).toBe(true);
	});

	it('ignores keys that are not lint options', () => {
		const data = { mainNotesFolder: 'Notes', autoLint: false, unknown: 1 } as Parameters<typeof lintOptionsFrom>[0];
		expect(lintOptionsFrom(data)).toEqual(DEFAULT_LINT_OPTIONS);
	});
});
