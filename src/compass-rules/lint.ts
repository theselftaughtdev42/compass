/**
 * Compass's own lint rules: the previous link rules, which exist so Obsidian's graph shows sequences.
 * Source of truth: docs/spec/dotted-folgezettel-ids.md (note rules N5–N7).
 * Runs after the core lint over the same notes, using the rules module's ID helpers.
 */

import { formatId, isBareRoot, isStandalone, predecessorOf } from '../rules/dotted-folgezettel-id';
import { idFromBasename, MainNoteInput } from '../rules/lint';

export type CompassLintIssueKind = 'missing-previous-link' | 'previous-link-mismatch';

export type CompassLintRuleId = 'N6' | 'N7';

/** Each Compass lint issue kind's glossary name, as shown to the user. */
export const COMPASS_LINT_ISSUE_NAMES: Record<CompassLintIssueKind, string> = {
	'missing-previous-link': 'Missing previous link',
	'previous-link-mismatch': 'Previous link mismatch',
};

/** The note rule each Compass lint issue kind breaks. */
export const COMPASS_LINT_RULE_IDS: Record<CompassLintIssueKind, CompassLintRuleId> = {
	'missing-previous-link': 'N6',
	'previous-link-mismatch': 'N7',
};

/** One-line summary of each Compass rule, for the rule ID badge tooltip. */
export const COMPASS_LINT_RULE_SUMMARIES: Record<CompassLintRuleId, string> = {
	N6: 'Every note with a predecessor, outside chain 0, has a previous link.',
	N7: "A note's previous link points to its predecessor, except in chain 0.",
};

/** A main note as Compass lints it: the core input plus its `previous` property. */
export interface CompassNoteInput extends MainNoteInput {
	/** Raw `previous` frontmatter value, e.g. `"[[3a.1a-Other title]]"`. */
	previous: unknown;
}

interface IssueBase<K extends CompassLintIssueKind> {
	kind: K;
	/** Spec rule the issue breaks; always `COMPASS_LINT_RULE_IDS[kind]`. */
	rule: CompassLintRuleId;
	/** Vault path of the main note with the issue. */
	path: string;
}

/** A way one main note breaks a previous link rule. IDs are in canonical form; note references are vault paths. */
export type CompassLintIssue =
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
	  });

type IssueOf<K extends CompassLintIssueKind> = Extract<CompassLintIssue, { kind: K }>;

function issue<K extends CompassLintIssueKind>(
	kind: K,
	path: string,
	details: Omit<IssueOf<K>, 'kind' | 'rule' | 'path'>,
): IssueOf<K> {
	return { kind, rule: COMPASS_LINT_RULE_IDS[kind], path, ...details } as IssueOf<K>;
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

/**
 * Checks every main note's previous link against its predecessor (N6, N7). A note in a subfolder,
 * a note with a missing or malformed ID and a standalone note get no issues; a note in a subfolder
 * is never a predecessor or a link target.
 */
export function lintPreviousLinks(notes: CompassNoteInput[]): CompassLintIssue[] {
	const mainNotes = notes.filter((note) => !note.inSubfolder);
	const byId = new Map<string, CompassNoteInput[]>();
	const byBasename = new Map<string, string[]>();
	for (const note of mainNotes) {
		byBasename.set(note.basename, [...(byBasename.get(note.basename) ?? []), note.path]);
		const parsed = idFromBasename(note.basename);
		if (parsed.status === 'ok') {
			const key = formatId(parsed.id);
			byId.set(key, [...(byId.get(key) ?? []), note]);
		}
	}

	const issues: CompassLintIssue[] = [];
	for (const note of mainNotes) {
		const parsed = idFromBasename(note.basename);
		// A standalone note has no place in a sequence, so N6 and N7 don't apply.
		if (parsed.status !== 'ok' || isStandalone(parsed.id)) continue;
		const predecessor = predecessorOf(parsed.id);
		const predecessorKey = predecessor ? formatId(predecessor) : null;
		const predecessorNotes = predecessorKey ? (byId.get(predecessorKey) ?? []) : [];
		const predecessorPaths = predecessorNotes.map((n) => n.path);

		const targets = previousLinkTargets(note.previous);
		const [target] = targets;
		if (target === undefined) {
			// No predecessor, or a missing topic head note: nothing to link to.
			if (predecessor === null || predecessorKey === null) continue;
			if (predecessorNotes.length === 0 && isBareRoot(predecessor)) continue;
			issues.push(
				issue('missing-previous-link', note.path, {
					predecessorId: predecessorKey,
					predecessorPaths,
					unquoted: hasUnquotedLink(note.previous),
				}),
			);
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
