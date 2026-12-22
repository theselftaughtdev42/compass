/**
 * The Compass panel's view model, built from lint issues. Pure, so the panel
 * and the lint scripts read the same text.
 */

import { compareIds, DottedFolgezettelId } from '../rules/dotted-folgezettel-id';
import { LINT_ISSUE_NAMES, LINT_RULE_SUMMARIES, LintIssue, LintIssueKind, LintRuleId } from '../compass-rules/combined-lint';
import { CompassNoteInput } from '../compass-rules/lint';
import { idFromBasename } from '../rules/lint';

/** A fix the panel can offer for a lint issue. None exist yet (#6). */
export type LintAction = never;

export interface ReportIssue {
	kind: LintIssueKind;
	/** Glossary name, e.g. `Orphan`. */
	name: string;
	/** What is wrong, e.g. `predecessor 3b doesn't exist`, as text and the notes it names. */
	detailParts: DetailPart[];
	rule: LintRuleId;
	ruleSummary: string;
	actions: LintAction[];
}

/** A main note named in a lint issue's detail. */
export interface NoteRef {
	path: string;
	name: string;
}

export type DetailPart = string | NoteRef;

export interface NoteGroup {
	/** Vault path of the main note. */
	path: string;
	/** Filename without extension. */
	name: string;
	issues: ReportIssue[];
}

/** What a report covers: every main note, or one note by vault path. */
export type LintScope = { kind: 'all' } | { kind: 'note'; path: string };

export const ALL_NOTES: LintScope = { kind: 'all' };

export interface LintReport {
	scope: LintScope;
	/** The scope as shown in the panel header: "All notes" or the note's name. */
	scopeName: string;
	/** Notes with a missing or malformed ID, which can't be placed in the sequence. */
	unsortable: NoteGroup[];
	/** Notes with a valid ID, in Dotted Folgezettel order (R11). */
	sorted: NoteGroup[];
	/** Notes in a subfolder of the main notes folder, which aren't linted (N5), by path. */
	subfolder: NoteGroup[];
	/** Every lint issue, in the order the groups list them: for a single-note scope, the note's. */
	issues: ReportIssue[];
	issueCount: number;
	noteCount: number;
	/** "N lint issues in M notes" (single-note scope: "N lint issues"), or "No lint issues". */
	summary: string;
	/** Shown with notes without a valid ID when notes with a valid ID also have issues. */
	idFirstHint: string | null;
	/** Single-note scope: other notes with ID issues that may cause this note's issues. */
	elsewhereHint: string | null;
}

/** Issues on notes without a valid ID can cause orphans, skipped branches and mismatches after them. */
export const ID_FIRST_HINT = 'Fix these first: they may be the cause of other issues listed below';

const RULE_ORDER = Object.keys(LINT_RULE_SUMMARIES) as LintRuleId[];

/**
 * Builds the report for `allIssues`, found by linting `notes`. A single-note scope
 * keeps only that note's issues; they were still found against every note.
 */
export function buildReport(
	notes: CompassNoteInput[],
	allIssues: LintIssue[],
	scope: LintScope,
): LintReport {
	const basenames = new Map(notes.map((n) => [n.path, n.basename]));
	const nameOf = (path: string) => basenames.get(path) ?? basenameOf(path);
	const { issues, scopeName } =
		scope.kind === 'all'
			? { issues: allIssues, scopeName: 'All notes' }
			: {
					issues: allIssues.filter((issue) => issue.path === scope.path),
					scopeName: nameOf(scope.path),
				};

	const byPath = new Map<string, LintIssue[]>();
	for (const issue of issues) byPath.set(issue.path, [...(byPath.get(issue.path) ?? []), issue]);

	const unsortable: NoteGroup[] = [];
	const subfolder: NoteGroup[] = [];
	const sorted: { group: NoteGroup; id: DottedFolgezettelId }[] = [];
	for (const [path, noteIssues] of byPath) {
		const name = nameOf(path);
		const group: NoteGroup = {
			path,
			name,
			issues: [...noteIssues].sort(byRule).map((issue) => reportIssue(issue, nameOf)),
		};
		const id = idFromBasename(name);
		// Stryker disable next-line MethodExpression: a note in a subfolder gets only its N5 issue, so some and every agree.
		if (noteIssues.some(isInSubfolder)) subfolder.push(group);
		else if (id.status === 'ok') sorted.push({ group, id: id.id });
		else unsortable.push(group);
	}

	unsortable.sort((a, b) => compareText(a.path, b.path));
	subfolder.sort((a, b) => compareText(a.path, b.path));
	sorted.sort((a, b) => compareIds(a.id, b.id) || compareText(a.group.path, b.group.path));

	const summary = countText(issues.length, scope.kind === 'all' ? byPath.size : undefined);
	const elsewhere =
		scope.kind === 'note' && issues.length > 0
			? [...new Set(allIssues.filter((i) => !isInSubfolder(i)).map((i) => i.path))].filter(
					(path) => path !== scope.path && !hasValidId(nameOf(path)),
				).length
			: 0;
	const sortedGroups = sorted.map((s) => s.group);
	return {
		scope,
		scopeName,
		unsortable,
		sorted: sortedGroups,
		subfolder,
		issues: [...unsortable, ...sortedGroups, ...subfolder].flatMap((group) => group.issues),
		issueCount: issues.length,
		noteCount: byPath.size,
		summary,
		idFirstHint: unsortable.length > 0 && sorted.length > 0 ? ID_FIRST_HINT : null,
		elsewhereHint: elsewhere > 0 ? elsewhereText(elsewhere) : null,
	};
}

/** "N lint issues in M notes", or "N lint issues" without `noteCount`, or "No lint issues". */
export function countText(issueCount: number, noteCount?: number): string {
	if (issueCount === 0) return 'No lint issues';
	const issues = plural(issueCount, 'lint issue');
	return noteCount === undefined ? issues : `${issues} in ${plural(noteCount, 'note')}`;
}

/** "N notes elsewhere have ID issues, which may cause these". */
function elsewhereText(noteCount: number): string {
	const [has, issues] = noteCount === 1 ? ['has an', 'issue'] : ['have', 'issues'];
	return `${plural(noteCount, 'note')} elsewhere ${has} ID ${issues}, which may cause these`;
}

function reportIssue(issue: LintIssue, nameOf: (path: string) => string): ReportIssue {
	return {
		kind: issue.kind,
		name: LINT_ISSUE_NAMES[issue.kind],
		detailParts: detailOf(issue, nameOf),
		rule: issue.rule,
		ruleSummary: LINT_RULE_SUMMARIES[issue.rule],
		actions: [],
	};
}

function detailOf(issue: LintIssue, nameOf: (path: string) => string): DetailPart[] {
	const refs = (paths: string[]): NoteRef[] => paths.map((path) => ({ path, name: nameOf(path) }));
	switch (issue.kind) {
		case 'missing-id':
			return ["filename doesn't start with a Dotted Folgezettel ID"];
		case 'malformed-id':
			return [`"${idCandidate(nameOf(issue.path))}" isn't a valid Dotted Folgezettel ID`];
		case 'duplicate-id':
			return ['ID also used by ', ...list(refs(issue.sharedWith), 'and')];
		case 'orphan':
			return [`predecessor "${issue.predecessorId}" doesn't exist`];
		case 'skipped-branch':
			return [`"${issue.requiredBranchId}", the first note of the earlier branch, doesn't exist yet`];
		case 'missing-previous-link':
			return [
				'should link to ',
				...expected(issue.predecessorId, refs(issue.predecessorPaths)),
				...(issue.unquoted ? ['; quote the [[link]] in the previous property'] : []),
			];
		case 'previous-link-mismatch': {
			const targetNotes = refs(issue.targetPaths);
			const targets = issue.targets.map((target) => targetRef(target, targetNotes));
			const linksTo = ['links to ', ...list(targets, 'and')];
			if (issue.predecessorId === null) return [...linksTo, ', but a bare root has no predecessor'];
			// A single link to an existing main note may be the right parent, with this
			// note's ID left stale by a renumbering: relinking would attach it elsewhere.
			const parentMayHaveMoved = targets.length === 1 && typeof targets[0] !== 'string';
			return [
				...linksTo,
				', should link to ',
				...expected(issue.predecessorId, refs(issue.predecessorPaths)),
				...(parentMayHaveMoved ? [', or rename this note if its parent moved'] : []),
			];
		}
		case 'title-mismatch':
			if (issue.uncountedHeading !== null) {
				// Stryker disable next-line StringLiteral: a note with no title and no counted heading matches O1, so `title` isn't null here.
				return [`first heading "${issue.uncountedHeading}" isn't a # heading, should be "# ${issue.title ?? ''}"`];
			}
			// Stryker disable next-line StringLiteral: a note with no title and no heading matches O1, so `title` isn't null here.
			if (issue.heading === null) return [`no heading, should be "${issue.title ?? ''}"`];
			if (issue.title === null) return [`heading "${issue.heading}", but the filename has no title`];
			return [`heading "${issue.heading}" should be "${issue.title}"`];
		case 'in-subfolder':
			return ["isn't linted; move it to the top level of the main notes folder to lint it"];
	}
}

/** The note a previous link target names, if exactly one main note has that name. */
function targetRef(target: string, targetNotes: NoteRef[]): DetailPart {
	const [only, ...rest] = targetNotes.filter((n) => n.name === target);
	// Stryker disable next-line ConditionalExpression: main notes are the files of one folder, so no two share a name.
	return only && rest.length === 0 ? only : quoted(target);
}

/** The existing predecessor notes, or else the predecessor's ID. */
function expected(predecessorId: string, predecessors: NoteRef[]): DetailPart[] {
	return predecessors.length > 0 ? list(predecessors, 'or') : [quoted(predecessorId)];
}

/** Plain-text name, ID or link target, set off from the sentence around it. */
function quoted(text: string): string {
	return `"${text}"`;
}

/** The ID part of a filename: the text before the first `-`. */
function idCandidate(basename: string): string {
	const dash = basename.indexOf('-');
	return dash === -1 ? basename : basename.slice(0, dash);
}

/** `items` joined as "a, b and c". */
function list(items: DetailPart[], conjunction: 'and' | 'or'): DetailPart[] {
	return items.flatMap((item, i) => {
		if (i === 0) return [item];
		return [i === items.length - 1 ? ` ${conjunction} ` : ', ', item];
	});
}

/** Whether a filename starts with a valid ID: the same test that splits `unsortable` from `sorted`. */
function hasValidId(basename: string): boolean {
	return idFromBasename(basename).status === 'ok';
}

function isInSubfolder(issue: LintIssue): boolean {
	return issue.kind === 'in-subfolder';
}

/** Only N1 has two kinds, and a note has at most one of them, so the rule decides the order. */
function byRule(a: LintIssue, b: LintIssue): number {
	return RULE_ORDER.indexOf(a.rule) - RULE_ORDER.indexOf(b.rule);
}

/** Filename without folder or `.md` extension. */
export function basenameOf(path: string): string {
	return path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, '');
}

function compareText(a: string, b: string): number {
	// Stryker disable next-line EqualityOperator,ConditionalExpression: the paths compared are unique, and sort only checks for a negative result.
	return a < b ? -1 : a > b ? 1 : 0;
}

function plural(count: number, noun: string): string {
	return `${count} ${noun}${count === 1 ? '' : 's'}`;
}
