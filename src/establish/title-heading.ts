/** Gives an established note the heading that the title heading check (O1) needs, kept free of `obsidian` imports so it can be tested. */
import { countedHeading, headingMatchesTitle, LintOptions, newNoteHeading, NoteHeading, titleFromBasename } from 'dotted-folgezettel';

/** A note's first heading, and where it is in the note's text. */
export interface PlacedHeading extends NoteHeading {
	start: number;
	end: number;
}

export interface TextToHead {
	text: string;
	/** Where the text after the properties starts. */
	contentStart: number;
	/** The first heading, of any level; null if there is none. */
	heading: PlacedHeading | null;
}

/**
 * The note's text, with its heading corrected or added if a note named `basename` would otherwise be a title
 * mismatch. Throws, saying why, if that can't be done.
 */
export function withTitleHeading({ text, contentStart, heading }: TextToHead, basename: string, options: LintOptions): string {
	if (headingMatchesTitle(heading, basename, options)) return text;
	// With no title, a heading that is the ID passes if the options allow it.
	const title = titleFromBasename(basename) ?? (options.allowIdInHeading ? basename : null);
	// The only way to pass would be to delete the user's heading.
	if (title === null) throw new Error('it has a heading, so the title heading check needs it to have a title');
	if (heading && countedHeading(heading, options) !== null) {
		if (!text.slice(heading.start, heading.end).includes(heading.text)) throw new Error('its text has just changed, so try again');
		return `${text.slice(0, heading.start)}${'#'.repeat(heading.level)} ${title}${text.slice(heading.end)}`;
	}
	const [before, body] = [text.slice(0, contentStart), text.slice(contentStart)];
	const breakBefore = before === '' || before.endsWith('\n') ? '' : '\n';
	const breakAfter = body === '' || /^\r?\n/.test(body) ? '' : '\n';
	return before + breakBefore + newNoteHeading(title) + breakAfter + body;
}
