/**
 * Lint checks for main notes.
 * Source of truth: docs/spec/folgezettel-ids.md (note rules N1–N7, optional check O1).
 */

import {
	FolgezettelId,
	formatId,
	isBareRoot,
	isStandalone,
	parseId,
	predecessorOf,
	requiredEarlierBranchOf,
} from './folgezettel-id';
import { LINT_RULE_IDS, LintRuleId } from './rule-ids';

export type LintIssueKind =
	| 'missing-id'
	| 'malformed-id'
	| 'duplicate-id'
	| 'orphan'
	| 'skipped-branch'
	| 'missing-previous-link'
	| 'previous-link-mismatch'
	| 'title-mismatch';

/** Each lint issue kind's glossary name, as shown to the user. */
export const LINT_ISSUE_NAMES: Record<LintIssueKind, string> = {
	'missing-id': 'Missing ID',
	'malformed-id': 'Malformed ID',
	'duplicate-id': 'Duplicate ID',
	orphan: 'Orphan',
	'skipped-branch': 'Skipped branch',
	'missing-previous-link': 'Missing previous link',
	'previous-link-mismatch': 'Previous link mismatch',
	'title-mismatch': 'Title mismatch',
};

interface IssueBase<K extends LintIssueKind> {
	kind: K;
	/** Spec rule the issue breaks; always `LINT_RULE_IDS[kind]`. */
	rule: LintRuleId;
	/** Vault path of the main note with the issue. */
	path: string;
}

/**
 * A way one main note breaks the note rules, with the details needed to
 * explain it. IDs are in canonical form; note references are vault paths.
 */
export type LintIssue =
	| IssueBase<'missing-id'>
	| IssueBase<'malformed-id'>
	| (IssueBase<'duplicate-id'> & {
			/** The other main notes with the same ID. */
			sharedWith: string[];
	  })
	| (IssueBase<'orphan'> & {
			/** The predecessor that doesn't exist. */
			predecessorId: string;
	  })
	| (IssueBase<'skipped-branch'> & {
			/** The missing first note of the branch with one fewer dot. */
			requiredBranchId: string;
	  })
	| (IssueBase<'missing-previous-link'> & {
			/** What the previous link should point to. */
			predecessorId: string;
			/** Main notes with the predecessor's ID; empty if it doesn't exist. */
			predecessorPaths: string[];
			/** Whether `previous` holds an unquoted `[[...]]`, which isn't a link (N5). */
			unquoted: boolean;
	  })
	| (IssueBase<'previous-link-mismatch'> & {
			/** What the previous link should point to; null for a bare root. */
			predecessorId: string | null;
			/** Main notes with the predecessor's ID; empty if it doesn't exist. */
			predecessorPaths: string[];
			/** Every previous link target, as read by N5: no alias, heading, folder or `.md`. */
			targets: string[];
			/** Main notes the targets resolve to; empty if none do. */
			targetPaths: string[];
	  })
	| (IssueBase<'title-mismatch'> & {
			/** The note's heading, as O1 counts it; null if it has none. */
			heading: string | null;
			/** The first heading, if it didn't count because it isn't a `#` heading; else null. */
			uncountedHeading: string | null;
			/** The title part of the filename; null for a note with no title. */
			title: string | null;
	  });

type IssueOf<K extends LintIssueKind> = Extract<LintIssue, { kind: K }>;

function issue<K extends LintIssueKind>(
	kind: K,
	path: string,
	details: Omit<IssueOf<K>, 'kind' | 'rule' | 'path'>,
): IssueOf<K> {
	return { kind, rule: LINT_RULE_IDS[kind], path, ...details } as IssueOf<K>;
}

/** What the rules need to know about one main note. */
export interface MainNoteInput {
	path: string;
	/** Filename without extension, e.g. `3a.1b-Some title`. */
	basename: string;
	/** Raw `previous` frontmatter value, e.g. `"[[3a.1a-Other title]]"`. */
	previous: unknown;
	/** The note's first heading, of any level; null if it has none. */
	heading: NoteHeading | null;
}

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
	/** Also accept a heading that is the whole filename, ID included (O1). */
	allowIdInHeading: boolean;
}

export const DEFAULT_LINT_OPTIONS: LintOptions = {
	titleHeading: 'off',
	onlyCountH1Headings: true,
	allowIdInHeading: false,
};

type IdText =
	| { status: 'ok'; id: FolgezettelId }
	| { status: 'missing' }
	| { status: 'malformed' };

/**
 * The ID is the text before the first `-`, or the whole filename for a
 * title-less note. A filename starting with a digit is trying to carry an ID,
 * so if that ID doesn't parse it is malformed; any other filename has no ID.
 */
export function idFromBasename(basename: string): IdText {
	const dash = basename.indexOf('-');
	const candidate = dash === -1 ? basename : basename.slice(0, dash);
	const id = parseId(candidate);
	if (id) return { status: 'ok', id };
	return /^\d/.test(basename) ? { status: 'malformed' } : { status: 'missing' };
}

/**
 * Link targets from a `previous` value, each stripped of alias, heading,
 * folder and `.md`. Accepts a single link or a list of links, as Obsidian's
 * list property writes. Empty if there is no link.
 */
export function previousLinkTargets(value: unknown): string[] {
	const items = Array.isArray(value) ? (value as unknown[]) : [value];
	return items.map(linkTarget).filter((target): target is string => target !== null);
}

/**
 * Whether a `previous` value holds an unquoted `[[...]]`: YAML parses it as a
 * list inside a list, which Obsidian doesn't read as a link.
 */
export function hasUnquotedLink(value: unknown): boolean {
	return Array.isArray(value) && value.some((item) => Array.isArray(item));
}

function linkTarget(value: unknown): string | null {
	if (typeof value !== 'string') return null;
	let text = value.trim();
	const wiki = /^\[\[([^\]]*)\]\]$/.exec(text);
	if (wiki) text = wiki[1] ?? '';
	text = text.split('|')[0]?.split('#')[0]?.trim() ?? '';
	text = text.slice(text.lastIndexOf('/') + 1).replace(/\.md$/i, '');
	return text === '' ? null : text;
}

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

/** Lints every main note in `notes` against the others. */
export function lintNotes(
	notes: MainNoteInput[],
	options: LintOptions = DEFAULT_LINT_OPTIONS,
): LintIssue[] {
	const issues: LintIssue[] = [];
	const parsed: { note: MainNoteInput; id: FolgezettelId; key: string }[] = [];
	const byId = new Map<string, MainNoteInput[]>();
	const byBasename = new Map<string, string[]>();

	for (const note of notes) {
		byBasename.set(note.basename, [...(byBasename.get(note.basename) ?? []), note.path]);
		const result = idFromBasename(note.basename);
		if (result.status === 'missing') {
			issues.push(issue('missing-id', note.path, {}));
		} else if (result.status === 'malformed') {
			issues.push(issue('malformed-id', note.path, {}));
		} else {
			const key = formatId(result.id);
			parsed.push({ note, id: result.id, key });
			byId.set(key, [...(byId.get(key) ?? []), note]);
		}
	}

	for (const { note, id, key } of parsed) {
		const notesWithId = byId.get(key) ?? [];
		if (notesWithId.length > 1) {
			const sharedWith = notesWithId.filter((n) => n !== note).map((n) => n.path);
			issues.push(issue('duplicate-id', note.path, { sharedWith }));
		}

		// A standalone note has no place in a sequence, so N3, N4, N6 and N7 don't apply.
		if (!isStandalone(id)) {
			const predecessor = predecessorOf(id);
			const predecessorKey = predecessor ? formatId(predecessor) : null;
			const predecessorNotes = predecessorKey ? (byId.get(predecessorKey) ?? []) : [];
			const predecessorPaths = predecessorNotes.map((n) => n.path);
			const predecessorMissing = predecessor !== null && predecessorNotes.length === 0;

			if (predecessorKey !== null && predecessorMissing && !isBareRoot(predecessor)) {
				issues.push(issue('orphan', note.path, { predecessorId: predecessorKey }));
			}

			const earlierBranch = requiredEarlierBranchOf(id);
			const earlierBranchKey = earlierBranch ? formatId(earlierBranch) : null;
			if (earlierBranchKey !== null && !byId.has(earlierBranchKey)) {
				issues.push(issue('skipped-branch', note.path, { requiredBranchId: earlierBranchKey }));
			}

			const targets = previousLinkTargets(note.previous);
			const [target] = targets;
			if (target === undefined) {
				const excused =
					predecessorKey === null || (predecessorMissing && isBareRoot(predecessor));
				if (!excused) {
					issues.push(
						issue('missing-previous-link', note.path, {
							predecessorId: predecessorKey,
							predecessorPaths,
							unquoted: hasUnquotedLink(note.previous),
						}),
					);
				}
			} else if (
				// A note has one predecessor, so more than one previous link is a mismatch.
				targets.length > 1 ||
				!linkMatchesPredecessor(target, predecessorKey, predecessorNotes)
			) {
				const targetPaths = [...new Set(targets.flatMap((t) => byBasename.get(t) ?? []))];
				issues.push(
					issue('previous-link-mismatch', note.path, {
						predecessorId: predecessorKey,
						predecessorPaths,
						targets,
						targetPaths,
					}),
				);
			}
		}

		if (!headingMatchesTitle(note.heading, note.basename, options)) {
			const heading = countedHeading(note.heading, options);
			issues.push(
				issue('title-mismatch', note.path, {
					heading,
					uncountedHeading: heading === null && note.heading ? note.heading.text : null,
					title: titleFromBasename(note.basename),
				}),
			);
		}
	}

	return issues;
}

function linkMatchesPredecessor(
	target: string,
	predecessorKey: string | null,
	predecessorNotes: MainNoteInput[],
): boolean {
	if (predecessorKey === null) return false;
	if (predecessorNotes.length > 0) {
		return predecessorNotes.some((n) => n.basename === target);
	}
	// Predecessor doesn't exist: the link can only mirror its ID.
	const linked = idFromBasename(target);
	return linked.status === 'ok' && formatId(linked.id) === predecessorKey;
}
