import type { NoteHeading } from '../rules/title-heading';
import { stripFrontmatter } from './frontmatter';

const ATX_HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/**
 * A markdown file's first heading, of any level, with its text trimmed; null
 * if it has none. Reads `#` headings outside properties and fenced code blocks, as
 * Obsidian's metadata cache does. Underlined (setext) headings aren't read.
 */
export function firstHeading(markdown: string): NoteHeading | null {
	let fence: string | null = null;
	for (const line of stripFrontmatter(markdown).split(/\r?\n/)) {
		const marker = FENCE.exec(line)?.[1];
		if (fence !== null) {
			if (marker !== undefined && marker[0] === fence[0] && marker.length >= fence.length) fence = null;
			continue;
		}
		if (marker) {
			fence = marker;
			continue;
		}
		const match = ATX_HEADING.exec(line);
		const text = match?.[2]?.trim();
		if (match && text) return { text, level: match[1]?.length ?? 1 };
	}
	return null;
}
