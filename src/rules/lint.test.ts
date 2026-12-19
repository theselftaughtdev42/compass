import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import examples from '../../docs/spec/examples.json';
import {
	idFromBasename,
	idsOf,
	LINT_ISSUE_NAMES,
	LintIssueKind,
	lintNotes,
	MainNoteInput,
	previousLinkTargets,
} from './lint';
import { LINT_RULE_IDS, LINT_RULE_SUMMARIES, LintRuleId } from './rule-ids';
import { DEFAULT_LINT_OPTIONS, LintOptions, titleFromBasename } from './title-heading';

/**
 * Builds a note; `previous` is the raw property value, as in examples.json.
 * Its heading is its title unless given (null for no heading), at `level` (default 1).
 */
function note(
	basename: string,
	previous?: unknown,
	heading?: string | null,
	level = 1,
	inSubfolder = false,
): MainNoteInput {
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

/** Lint issues as in examples.json: [basename, kind, details], paths as basenames. */
function lint(
	notes: MainNoteInput[],
	options?: LintOptions,
): [string, string, Record<string, unknown>][] {
	return lintNotes(notes, options).map(({ kind, rule, path, ...details }) => {
		expect(rule).toBe(LINT_RULE_IDS[kind]);
		const shown: Record<string, unknown> = { ...details };
		for (const field of PATH_FIELDS) {
			const paths = shown[field];
			if (Array.isArray(paths)) shown[field] = (paths as string[]).map(basenameOf);
		}
		return [basenameOf(path), kind, shown];
	});
}

// Rule numbers refer to docs/spec/dotted-folgezettel-ids.md.

describe('N1 filename', () => {
	it.each(examples.filenames)('%s → %s', (basename, status) => {
		expect(idFromBasename(basename).status).toBe(status);
	});
});

describe('N5 previous link value', () => {
	it.each(examples.previousLinks as [unknown, string[]][])('%j → %j', (value, expected) => {
		expect(previousLinkTargets(value)).toEqual(expected);
	});
});

describe('lintNotes', () => {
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
	const spec = readFileSync(new URL('../../docs/spec/dotted-folgezettel-ids.md', import.meta.url), 'utf8');
	const section = (rule: LintRuleId) =>
		spec.split(/^### /m).find((s) => s.startsWith(`${rule}. `)) ?? '';

	it.each(Object.entries(LINT_RULE_IDS) as [LintIssueKind, LintRuleId][])(
		'%s → %s, as the spec names it',
		(kind, rule) => {
			expect(section(rule).toLowerCase()).toContain(`*${LINT_ISSUE_NAMES[kind].toLowerCase()}*`);
		},
	);

	it.each(Object.values(LINT_RULE_IDS))('%s has a one-line summary', (rule) => {
		expect(LINT_RULE_SUMMARIES[rule]).toMatch(/^[^\n]+$/);
	});
});

describe('idsOf', () => {
	it('keeps the valid IDs, as written by formatId, and skips the rest', () => {
		expect(idsOf(['3a-Title', '3b', 'Some note', '3A-Upper'])).toEqual(new Set(['3a', '3b']));
	});
});
