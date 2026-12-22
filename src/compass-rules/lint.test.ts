import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import examples from '../../docs/spec/compass-examples.json';
import { DEFAULT_LINT_OPTIONS, LintOptions, titleFromBasename } from '../rules/title-heading';
import { LINT_RULE_SUMMARIES, lintMainNotes } from './combined-lint';
import {
	COMPASS_LINT_ISSUE_NAMES,
	COMPASS_LINT_RULE_IDS,
	COMPASS_LINT_RULE_SUMMARIES,
	CompassLintIssueKind,
	CompassLintRuleId,
	CompassNoteInput,
	previousLinkTargets,
} from './lint';
import { CORE_LINT_RULE_IDS } from '../rules/rule-ids';

/**
 * Builds a note; `previous` is the raw property value, as in compass-examples.json.
 * Its heading is its title unless given (null for no heading), at `level` (default 1).
 */
function note(
	basename: string,
	previous?: unknown,
	heading?: string | null,
	level = 1,
	inSubfolder = false,
): CompassNoteInput {
	const text = heading === undefined ? titleFromBasename(basename) : heading;
	return {
		path: `Main Notes/${basename}.md`,
		...(inSubfolder ? { inSubfolder } : {}),
		basename,
		previous,
		heading: text === null ? null : { text, level },
	};
}

const basenameOf = (path: string) => path.replace(/^Main Notes\/|\.md$/g, '');
const PATH_FIELDS = ['sharedWith', 'predecessorPaths', 'targetPaths'];
const RULE_IDS: Record<string, string> = { ...CORE_LINT_RULE_IDS, ...COMPASS_LINT_RULE_IDS };

/** Lint issues as in compass-examples.json: [basename, kind, details], paths as basenames. */
function lint(
	notes: CompassNoteInput[],
	options?: LintOptions,
): [string, string, Record<string, unknown>][] {
	return lintMainNotes(notes, options).map(({ kind, rule, path, ...details }) => {
		expect(rule).toBe(RULE_IDS[kind]);
		const shown: Record<string, unknown> = { ...details };
		for (const field of PATH_FIELDS) {
			const paths = shown[field];
			if (Array.isArray(paths)) shown[field] = (paths as string[]).map(basenameOf);
		}
		return [basenameOf(path), kind, shown];
	});
}

// Rule numbers refer to docs/spec/compass-rules.md, which extends docs/spec/dotted-folgezettel-ids.md.

describe('C1 previous link value', () => {
	it.each(examples.previousLinks as [unknown, string[]][])('%j → %j', (value, expected) => {
		expect(previousLinkTargets(value)).toEqual(expected);
	});
});

describe('lintMainNotes', () => {
	interface LintExample {
		rule: string;
		name: string;
		notes: { basename: string; previous?: unknown; heading?: string | null; headingLevel?: number; inSubfolder?: boolean }[];
		options?: Partial<LintOptions>;
		issues: unknown[];
	}
	it.each(examples.lint as LintExample[])('$rule: $name', ({ notes, options, issues }) => {
		const inputs = notes.map((n) => note(n.basename, n.previous, n.heading, n.headingLevel, n.inSubfolder));
		expect(lint(inputs, { ...DEFAULT_LINT_OPTIONS, ...options })).toEqual(issues);
	});
});

describe('rule IDs', () => {
	const spec = readFileSync(new URL('../../docs/spec/compass-rules.md', import.meta.url), 'utf8');
	const section = (rule: CompassLintRuleId) =>
		spec.split(/^### /m).find((s) => s.startsWith(`${rule}. `)) ?? '';

	it.each(Object.entries(COMPASS_LINT_RULE_IDS) as [CompassLintIssueKind, CompassLintRuleId][])(
		'%s → %s, as the spec names it',
		(kind, rule) => {
			expect(section(rule).toLowerCase()).toContain(`*${COMPASS_LINT_ISSUE_NAMES[kind].toLowerCase()}*`);
		},
	);

	it.each(Object.values(COMPASS_LINT_RULE_IDS))('%s has a one-line summary', (rule) => {
		expect(COMPASS_LINT_RULE_SUMMARIES[rule]).toMatch(/^[^\n]+$/);
	});

	it('lists every rule in spec order', () => {
		expect(Object.keys(LINT_RULE_SUMMARIES)).toEqual(['N1', 'N2', 'N3', 'N4', 'N5', 'C2', 'C3', 'O1']);
	});
});
