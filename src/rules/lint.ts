/**
 * Lint checks for main notes.
 * Source of truth: docs/spec/dotted-folgezettel-ids.md (note rules N1–N8, optional check O1).
 */

import {
	DottedFolgezettelId,
	formatId,
	isBareRoot,
	isStandalone,
	parseId,
	predecessorOf,
	requiredEarlierBranchOf,
} from './dotted-folgezettel-id';
import { LINT_RULE_IDS, LintRuleId } from './rule-ids';
import {
	countedHeading,
	DEFAULT_LINT_OPTIONS,
	headingMatchesTitle,
	LintOptions,
	NoteHeading,
	titleFromBasename,
} from './title-heading';

export type LintIssueKind =
	| 'missing-id'
	| 'malformed-id'
	| 'duplicate-id'
	| 'orphan'
	| 'skipped-branch'
	| 'missing-previous-link'
	| 'previous-link-mismatch'
	| 'title-mismatch'
	| 'in-subfolder';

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
	'in-subfolder': 'Note in a subfolder',
};

interface IssueBase<K extends LintIssueKind> {
	kind: K;
	/** Spec rule the issue breaks; always `LINT_RULE_IDS[kind]`. */
	rule: LintRuleId;
	/** Vault path of the note with the issue: a main note, or for `in-subfolder` a note in a subfolder. */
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
	  })
	| IssueBase<'in-subfolder'>;

type IssueOf<K extends LintIssueKind> = Extract<LintIssue, { kind: K }>;

function issue<K extends LintIssueKind>(
	kind: K,
	path: string,
	details: Omit<IssueOf<K>, 'kind' | 'rule' | 'path'>,
): IssueOf<K> {
	return { kind, rule: LINT_RULE_IDS[kind], path, ...details } as IssueOf<K>;
}

/** What the rules need to know about one note in the main notes folder. */
export interface MainNoteInput {
	path: string;
	/** In a subfolder of the main notes folder, so not a main note: it gets only N8. */
	inSubfolder?: boolean;
	/** Filename without extension, e.g. `3a.1b-Some title`. */
	basename: string;
	/** Raw `previous` frontmatter value, e.g. `"[[3a.1a-Other title]]"`. */
	previous: unknown;
	/** The note's first heading, of any level; null if it has none. */
	heading: NoteHeading | null;
}

type IdText =
	| { status: 'ok'; id: DottedFolgezettelId }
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

/** The IDs, as written by formatId, of the basenames that have a valid one. */
export function idsOf(basenames: Iterable<string>): Set<string> {
	const ids = new Set<string>();
	for (const basename of basenames) {
		const parsed = idFromBasename(basename);
		if (parsed.status === 'ok') ids.add(formatId(parsed.id));
	}
	return ids;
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
	// Stryker disable next-line StringLiteral: a match always has group 1
	if (wiki) text = wiki[1] ?? '';
	// Stryker disable next-line StringLiteral: split always returns at least one part
	text = text.split('|')[0]?.split('#')[0]?.trim() ?? '';
	text = text.slice(text.lastIndexOf('/') + 1).replace(/\.md$/i, '');
	return text === '' ? null : text;
}

/** Lints every main note in `notes` against the others. A note in a subfolder gets only N8 and counts for nothing else. */
export function lintNotes(
	notes: MainNoteInput[],
	options: LintOptions = DEFAULT_LINT_OPTIONS,
): LintIssue[] {
	const issues: LintIssue[] = [];
	const parsed: { note: MainNoteInput; id: DottedFolgezettelId; key: string }[] = [];
	const byId = new Map<string, MainNoteInput[]>();
	const byBasename = new Map<string, string[]>();

	for (const note of notes) {
		if (note.inSubfolder) {
			issues.push(issue('in-subfolder', note.path, {}));
			continue;
		}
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
	if (predecessorNotes.length > 0) {
		return predecessorNotes.some((n) => n.basename === target);
	}
	// Predecessor doesn't exist: the link can only mirror its ID. No predecessor
	// (null key) matches no link.
	const linked = idFromBasename(target);
	return linked.status === 'ok' && formatId(linked.id) === predecessorKey;
}
