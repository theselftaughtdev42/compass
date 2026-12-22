import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import examples from '../spec/examples.json';
import {
	CORE_LINT_ISSUE_NAMES,
	CORE_LINT_RULE_IDS,
	CORE_LINT_RULE_SUMMARIES,
	CoreLintIssueKind,
	CoreLintRuleId,
	DEFAULT_LINT_OPTIONS,
	idFromBasename,
	idsOf,
	lintNotes,
	LintOptions,
	MainNoteInput,
	TITLE_HEADING_MODES,
	titleFromBasename,
} from 'dotted-folgezettel';

/** Builds a note. Its heading is its title unless given (null for no heading), at `level` (default 1). */
function note(
	basename: string,
	heading?: string | null,
	level = 1,
	inSubfolder = false,
): MainNoteInput {
	const text = heading === undefined ? titleFromBasename(basename) : heading;
	return {
		path: `Main Notes/${basename}.md`,
		...(inSubfolder ? { inSubfolder } : {}),
		basename,
		heading: text === null ? null : { text, level },
	};
}

const basenameOf = (path: string) => path.replace(/^Main Notes\/|\.md$/g, '');
const PATH_FIELDS = ['sharedWith'];

/** Lint issues as in examples.json: [basename, kind, details], paths as basenames. */
function lint(
	notes: MainNoteInput[],
	options?: LintOptions,
): [string, string, Record<string, unknown>][] {
	return lintNotes(notes, options).map(({ kind, rule, path, ...details }) => {
		expect(rule).toBe(CORE_LINT_RULE_IDS[kind]);
		const shown: Record<string, unknown> = { ...details };
		for (const field of PATH_FIELDS) {
			const paths = shown[field];
			if (Array.isArray(paths)) shown[field] = (paths as string[]).map(basenameOf);
		}
		return [basenameOf(path), kind, shown];
	});
}

// Rule numbers refer to spec/dotted-folgezettel-ids.md.

describe('N1 filename', () => {
	it.each(examples.filenames)('%s → %s', (basename, status) => {
		expect(idFromBasename(basename).status).toBe(status);
	});
});

describe('lintNotes', () => {
	interface LintExample {
		rule: string;
		name: string;
		notes: { basename: string; heading?: string | null; headingLevel?: number; inSubfolder?: boolean }[];
		options?: Partial<LintOptions>;
		issues: unknown[];
	}
	it.each(examples.lint as LintExample[])('$rule: $name', ({ notes, options, issues }) => {
		const inputs = notes.map((n) => note(n.basename, n.heading, n.headingLevel, n.inSubfolder));
		expect(lint(inputs, { ...DEFAULT_LINT_OPTIONS, ...options })).toEqual(issues);
	});
});

describe('rule IDs', () => {
	const spec = readFileSync(new URL('../spec/dotted-folgezettel-ids.md', import.meta.url), 'utf8');
	const section = (rule: CoreLintRuleId) =>
		spec.split(/^### /m).find((s) => s.startsWith(`${rule}. `)) ?? '';

	it.each(Object.entries(CORE_LINT_RULE_IDS) as [CoreLintIssueKind, CoreLintRuleId][])(
		'%s → %s, as the spec names it',
		(kind, rule) => {
			expect(CORE_LINT_ISSUE_NAMES[kind]).toMatch(/\w/);
			expect(section(rule).toLowerCase()).toContain(`*${CORE_LINT_ISSUE_NAMES[kind].toLowerCase()}*`);
		},
	);

	it.each(Object.values(CORE_LINT_RULE_IDS))('%s has a one-line summary', (rule) => {
		expect(CORE_LINT_RULE_SUMMARIES[rule]).toMatch(/^[^\n]+$/);
	});
});

it('reads no previous property', () => {
	const withPrevious = { ...note('3b-B'), previous: '[[Nowhere]]' };
	expect(lintNotes([note('3a-A'), withPrevious])).toEqual([]);
});

describe('idsOf', () => {
	it('keeps the valid IDs, as written by formatId, and skips the rest', () => {
		expect(idsOf(['3a-Title', '3b', 'Some note', '3A-Upper'])).toEqual(new Set(['3a', '3b']));
	});
});

describe('lint options', () => {
	it('offers each O1 mode, with O1 off by default', () => {
		expect(TITLE_HEADING_MODES).toEqual(['off', 'if-present', 'required']);
		expect(DEFAULT_LINT_OPTIONS.titleHeading).toBe('off');
	});
});
