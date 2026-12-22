/**
 * Lint checks for main notes: the ID, folder and title-heading rules.
 * Source of truth: docs/spec/dotted-folgezettel-ids.md (note rules N1–N4 and N8, optional check O1).
 * The previous link rules (N5–N7) are Compass's own: see src/compass-rules/lint.ts.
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
import { CORE_LINT_RULE_IDS, CoreLintRuleId } from './rule-ids';
import {
	countedHeading,
	DEFAULT_LINT_OPTIONS,
	headingMatchesTitle,
	LintOptions,
	NoteHeading,
	titleFromBasename,
} from './title-heading';

export type CoreLintIssueKind =
	| 'missing-id'
	| 'malformed-id'
	| 'duplicate-id'
	| 'orphan'
	| 'skipped-branch'
	| 'title-mismatch'
	| 'in-subfolder';

/** Each core lint issue kind's glossary name, as shown to the user. */
export const CORE_LINT_ISSUE_NAMES: Record<CoreLintIssueKind, string> = {
	'missing-id': 'Missing ID',
	'malformed-id': 'Malformed ID',
	'duplicate-id': 'Duplicate ID',
	orphan: 'Orphan',
	'skipped-branch': 'Skipped branch',
	'title-mismatch': 'Title mismatch',
	'in-subfolder': 'Note in a subfolder',
};

interface IssueBase<K extends CoreLintIssueKind> {
	kind: K;
	/** Spec rule the issue breaks; always `CORE_LINT_RULE_IDS[kind]`. */
	rule: CoreLintRuleId;
	/** Vault path of the note with the issue: a main note, or for `in-subfolder` a note in a subfolder. */
	path: string;
}

/**
 * A way one main note breaks the note rules, with the details needed to
 * explain it. IDs are in canonical form; note references are vault paths.
 */
export type CoreLintIssue =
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
	| (IssueBase<'title-mismatch'> & {
			/** The note's heading, as O1 counts it; null if it has none. */
			heading: string | null;
			/** The first heading, if it didn't count because it isn't a `#` heading; else null. */
			uncountedHeading: string | null;
			/** The title part of the filename; null for a note with no title. */
			title: string | null;
	  })
	| IssueBase<'in-subfolder'>;

type IssueOf<K extends CoreLintIssueKind> = Extract<CoreLintIssue, { kind: K }>;

function issue<K extends CoreLintIssueKind>(
	kind: K,
	path: string,
	details: Omit<IssueOf<K>, 'kind' | 'rule' | 'path'>,
): IssueOf<K> {
	return { kind, rule: CORE_LINT_RULE_IDS[kind], path, ...details } as IssueOf<K>;
}

/** What the rules need to know about one note in the main notes folder. */
export interface MainNoteInput {
	path: string;
	/** In a subfolder of the main notes folder, so not a main note: it gets only N8. */
	inSubfolder?: boolean;
	/** Filename without extension, e.g. `3a.1b-Some title`. */
	basename: string;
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

/** Lints every main note in `notes` against the others. A note in a subfolder gets only N8 and counts for nothing else. */
export function lintNotes(
	notes: MainNoteInput[],
	options: LintOptions = DEFAULT_LINT_OPTIONS,
): CoreLintIssue[] {
	const issues: CoreLintIssue[] = [];
	const parsed: { note: MainNoteInput; id: DottedFolgezettelId; key: string }[] = [];
	const byId = new Map<string, MainNoteInput[]>();

	for (const note of notes) {
		if (note.inSubfolder) {
			issues.push(issue('in-subfolder', note.path, {}));
			continue;
		}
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

		// A standalone note has no place in a sequence, so N3 and N4 don't apply.
		if (!isStandalone(id)) {
			const predecessor = predecessorOf(id);
			const predecessorKey = predecessor ? formatId(predecessor) : null;
			if (predecessor && predecessorKey && !byId.has(predecessorKey) && !isBareRoot(predecessor)) {
				issues.push(issue('orphan', note.path, { predecessorId: predecessorKey }));
			}

			const earlierBranch = requiredEarlierBranchOf(id);
			const earlierBranchKey = earlierBranch ? formatId(earlierBranch) : null;
			if (earlierBranchKey !== null && !byId.has(earlierBranchKey)) {
				issues.push(issue('skipped-branch', note.path, { requiredBranchId: earlierBranchKey }));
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
