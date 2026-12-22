import { newNoteHeading } from 'dotted-folgezettel';

/** The new note's text: a quoted previous link (C1) if it follows a note, then a `# <title>` heading if wanted. */
export function newNoteContent(previous: string | null, heading: string | null): string {
	const frontMatter = previous === null ? '' : `---\nprevious: ${JSON.stringify(`[[${previous}]]`)}\n---\n`;
	return frontMatter + newNoteHeading(heading);
}
