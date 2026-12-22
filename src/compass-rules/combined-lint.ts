/**
 * The plugin's lint: the core lint, then Compass's own rules over the same notes.
 * Its issues are a plain union of the two; there's no registry.
 */

import { CORE_LINT_ISSUE_NAMES, CoreLintIssue, CoreLintIssueKind, lintNotes } from '../rules/lint';
import { CORE_LINT_RULE_SUMMARIES, CoreLintRuleId } from '../rules/rule-ids';
import { LintOptions } from '../rules/title-heading';
import {
	COMPASS_LINT_ISSUE_NAMES,
	COMPASS_LINT_RULE_SUMMARIES,
	CompassLintIssue,
	CompassLintIssueKind,
	CompassLintRuleId,
	CompassNoteInput,
	lintPreviousLinks,
} from './lint';

export type LintIssue = CoreLintIssue | CompassLintIssue;
export type LintIssueKind = CoreLintIssueKind | CompassLintIssueKind;
export type LintRuleId = CoreLintRuleId | CompassLintRuleId;

/** Each lint issue kind's glossary name, as shown to the user. */
export const LINT_ISSUE_NAMES: Record<LintIssueKind, string> = { ...CORE_LINT_ISSUE_NAMES, ...COMPASS_LINT_ISSUE_NAMES };

/** One-line summary of each rule, for the rule ID badge tooltip, in the order a note's issues are listed. */
export const LINT_RULE_SUMMARIES: Record<LintRuleId, string> = {
	N1: CORE_LINT_RULE_SUMMARIES.N1,
	N2: CORE_LINT_RULE_SUMMARIES.N2,
	N3: CORE_LINT_RULE_SUMMARIES.N3,
	N4: CORE_LINT_RULE_SUMMARIES.N4,
	N5: CORE_LINT_RULE_SUMMARIES.N5,
	C2: COMPASS_LINT_RULE_SUMMARIES.C2,
	C3: COMPASS_LINT_RULE_SUMMARIES.C3,
	O1: CORE_LINT_RULE_SUMMARIES.O1,
};

/** Lints every note in `notes`: core issues first, then Compass issues. */
export function lintMainNotes(notes: CompassNoteInput[], options?: LintOptions): LintIssue[] {
	return [...lintNotes(notes, options), ...lintPreviousLinks(notes)];
}
