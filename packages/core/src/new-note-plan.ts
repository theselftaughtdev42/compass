/**
 * What a new main note gets: its ID and the note it follows, or why it can't be made; then its filename and
 * heading. Pure, so it stays easy to test. Rules are in spec/dotted-folgezettel-ids.md (R6–R8).
 */
import {
	branchOf,
	DottedFolgezettelId,
	formatId,
	isStandalone,
	MAX_ROOT,
	nextOf,
	parseId,
} from './dotted-folgezettel-id';
import { idFromBasename } from './lint';

/**
 * A new note's ID and `previous`, the filename (without `.md`) of the note it follows in its sequence, or
 * why it can't be made. `previous` is null when the note follows no note: a new chain, or a note made from a
 * standalone note.
 */
export type NewNotePlan = { ok: true; id: string; previous: string | null } | { ok: false; reason: string };

/**
 * The next note after the note named `basename`, offered only on a last note: one whose next note
 * doesn't exist yet. `existingIds` are the IDs of every main note.
 */
export function planNextNote(basename: string, existingIds: ReadonlySet<string>): NewNotePlan {
	const id = noteId(basename);
	if (!id) return refuse('Filename has no valid ID. Therefore, the next note ID cannot be determined.');
	const next = nextOf(id);
	if (!next) return refuse(`${formatId(id)} has no next ID`);
	const nextId = formatId(next);
	if (existingIds.has(nextId)) return refuse(`${nextId} already exists`);
	return { ok: true, id: nextId, previous: previousOf(id, basename) };
}

/**
 * A branch off the note named `basename`, offered only once its next note exists. It is the first
 * branch whose first note is free: `3a1`, then `3a.1`, `3a..1` …. A note with no next ID can only
 * go on by branching, so it may branch straight away.
 */
export function planBranch(basename: string, existingIds: ReadonlySet<string>): NewNotePlan {
	const id = noteId(basename);
	if (!id) return refuse('Filename has no valid ID. Therefore, the branch ID cannot be determined.');
	const next = nextOf(id);
	if (next && !existingIds.has(formatId(next))) return refuse('No next note yet: add a next note instead');
	for (let extra = 0; ; extra++) {
		const branchId = formatId(branchOf(id, extra));
		if (!existingIds.has(branchId)) return { ok: true, id: branchId, previous: previousOf(id, basename) };
	}
}

/**
 * The first note of a new chain: the highest root in use plus one, never filling a gap, and chain 0
 * doesn't count. Its predecessor is a bare root, so it follows no note. Refused once the highest
 * root is the largest one (R1).
 */
export function planNewChain(existingIds: ReadonlySet<string>): NewNotePlan {
	let highest = 0;
	for (const text of existingIds) highest = Math.max(highest, parseId(text)?.root ?? 0);
	if (highest >= MAX_ROOT) return refuse(`${highest} is the largest root, so no chain can come after it`);
	return { ok: true, id: `${highest + 1}a`, previous: null };
}

/** Characters Obsidian can't use in a filename or a link to it. */
const FORBIDDEN_TITLE_CHARACTERS = /[\\/:*?"<>|#^[\]]/;

/**
 * The longest filename most file systems allow, in UTF-8 bytes. Windows counts UTF-16 units instead,
 * which never comes to more, so a name within this fits everywhere.
 */
const MAX_FILENAME_BYTES = 255;

/**
 * Why `title` can't go in the filename of the note with ID `id`, or null if it can. Besides the
 * characters Obsidian can't use, a trailing `.` is refused, as Windows and some sync tools strip it,
 * and so is a filename, `.md` included, longer than the file system allows.
 */
export function titleError(id: string, title: string): string | null {
	const trimmed = title.trim();
	if (FORBIDDEN_TITLE_CHARACTERS.test(trimmed))
		return 'A title can\'t contain any of these characters: \\ / : * ? " < > | # ^ [ ]';
	if (trimmed.endsWith('.')) return "A title can't end with a dot";
	const filename = `${newNoteBasename(id, trimmed)}.md`;
	if (new TextEncoder().encode(filename).length > MAX_FILENAME_BYTES)
		return 'This title is too long for a filename: shorten it';
	return null;
}

/** The new note's filename without `.md`: `<id>-<title>`, or just `<id>` with a blank title. */
export function newNoteBasename(id: string, title: string): string {
	const trimmed = title.trim();
	return trimmed === '' ? id : `${id}-${trimmed}`;
}

/** The new note's `# <title>` heading line, or an empty string for a blank or absent title. */
export function newNoteHeading(title: string | null): string {
	const trimmed = title?.trim() ?? '';
	return trimmed === '' ? '' : `# ${trimmed}\n`;
}

function noteId(basename: string): DottedFolgezettelId | null {
	const parsed = idFromBasename(basename);
	return parsed.status === 'ok' ? parsed.id : null;
}

/** A standalone note has no place in a sequence, so a note made from one follows no note. */
function previousOf(id: DottedFolgezettelId, basename: string): string | null {
	return isStandalone(id) ? null : basename;
}

function refuse(reason: string): NewNotePlan {
	return { ok: false, reason };
}
