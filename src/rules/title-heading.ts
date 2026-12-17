/**
 * The optional title heading check (O1) and the lint options that set it up.
 * Source of truth: docs/spec/dotted-folgezettel-ids.md (optional check O1).
 */

export interface NoteHeading {
	/** Heading text, trimmed. */
	text: string;
	/** 1 for `#`, 2 for `##` and so on. */
	level: number;
}

/** How the optional title heading check (O1) runs. */
export type TitleHeadingMode = 'off' | 'if-present' | 'required';

export const TITLE_HEADING_MODES: readonly TitleHeadingMode[] = ['off', 'if-present', 'required'];

/** Settings that change what lint accepts. */
export interface LintOptions {
	/** Off: O1 doesn't run. If present: a note with no heading passes. Required: it doesn't. */
	titleHeading: TitleHeadingMode;
	/** Count the first heading only if it is a `#` heading (O1). */
	onlyCountH1Headings: boolean;
	/** Also accept a heading that is the whole filename, ID included, e.g. `# 3a-Title` (O1). */
	allowIdInHeading: boolean;
}

export const DEFAULT_LINT_OPTIONS: LintOptions = {
	titleHeading: 'off',
	onlyCountH1Headings: true,
	allowIdInHeading: false,
};

/** The title part of a filename: the text after the first `-`; null if there is none. */
export function titleFromBasename(basename: string): string | null {
	const dash = basename.indexOf('-');
	const title = dash === -1 ? '' : basename.slice(dash + 1);
	return title === '' ? null : title;
}

/**
 * The note's heading as O1 counts it: its first heading, unless
 * `onlyCountH1Headings` is on and that heading isn't a `#` heading.
 */
export function countedHeading(heading: NoteHeading | null, options: LintOptions): string | null {
	if (heading === null || (options.onlyCountH1Headings && heading.level !== 1)) return null;
	return heading.text;
}

/**
 * Whether a note's heading matches its filename (O1): the title, or no
 * heading for a note with no title. With `allowIdInHeading`, the whole
 * filename is accepted too; with `titleHeading` at `if-present`, so is no
 * heading. Always true with `titleHeading` off.
 */
export function headingMatchesTitle(
	heading: NoteHeading | null,
	basename: string,
	options: LintOptions,
): boolean {
	if (options.titleHeading === 'off') return true;
	const counted = countedHeading(heading, options);
	const title = titleFromBasename(basename);
	if (counted === null) return title === null || options.titleHeading === 'if-present';
	return counted === title || (options.allowIdInHeading && counted === basename);
}
