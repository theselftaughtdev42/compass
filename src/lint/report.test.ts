import { describe, expect, it } from 'vitest';
import { lintMainNotes } from '../compass-rules/combined-lint';
import { CompassNoteInput } from '../compass-rules/lint';
import { DEFAULT_LINT_OPTIONS, LintOptions, titleFromBasename } from '../rules/title-heading';
import { ALL_NOTES, basenameOf, buildReport, countText, DetailPart, LintReport, LintScope } from './report';

/** Builds a note whose heading is its title unless given. */
function note(
	basename: string,
	previous?: string | string[],
	heading: string | null = titleFromBasename(basename),
): CompassNoteInput {
	const link = (t: string) => `[[${t}]]`;
	return {
		path: `Main/${basename}.md`,
		basename,
		previous: Array.isArray(previous) ? previous.map(link) : previous && link(previous),
		heading: heading === null ? null : { text: heading, level: 1 },
	};
}

const TITLE_HEADING_ON: LintOptions = { ...DEFAULT_LINT_OPTIONS, titleHeading: 'required' };

function report(notes: CompassNoteInput[], scope: LintScope = ALL_NOTES): LintReport {
	return buildReport(notes, lintMainNotes(notes, TITLE_HEADING_ON), scope);
}

const text = (parts: DetailPart[]) => parts.map((p) => (typeof p === 'string' ? p : p.name)).join('');

/** Each group as [note name, ...issue lines], with the rule ID after `·`. */
function lines(r: LintReport): { unsortable: string[][]; sorted: string[][] } {
	const show = (groups: LintReport['sorted']) =>
		groups.map((g) => [
			g.name,
			...g.issues.map((i) => `${i.name}: ${text(i.detailParts)} · ${i.rule}`),
		]);
	return { unsortable: show(r.unsortable), sorted: show(r.sorted) };
}

describe('buildReport', () => {
	it('words every lint issue kind, with its rule ID', () => {
		const r = report([
			note('Loose'),
			note('3A-Bad'),
			note('3-Topic'),
			note('3a-A', '3-Topic'),
			note('3b-B', '3a-A'),
			note('3b-Other', '3a-A'),
			note('3c-C'),
			note('3e-E', '3d'),
			note('3c.1-Dotted', '3c-C'),
			note('3f-F', '3c-C'),
			note('3g-G', '3f-F', 'Gee'),
			note('4-Root', '3-Topic'),
		]);
		expect(lines(r)).toEqual({
			unsortable: [
				['3A-Bad', `Malformed ID: "3A" isn't a valid Dotted Folgezettel ID · N1`],
				['Loose', "Missing ID: filename doesn't start with a Dotted Folgezettel ID · N1"],
			],
			sorted: [
				['3b-B', 'Duplicate ID: ID also used by 3b-Other · N2'],
				['3b-Other', 'Duplicate ID: ID also used by 3b-B · N2'],
				['3c-C', 'Missing previous link: should link to 3b-B or 3b-Other · C2'],
				['3c.1-Dotted', `Skipped branch: "3c1", the first note of the earlier branch, doesn't exist yet · N4`],
				['3e-E', `Orphan: predecessor "3d" doesn't exist · N3`],
				['3f-F', 'Previous link mismatch: links to 3c-C, should link to 3e-E, or rename this note if its parent moved · C3'],
				['3g-G', 'Title mismatch: heading "Gee" should be "G" · O1'],
				['4-Root', 'Previous link mismatch: links to 3-Topic, but a bare root has no predecessor · C3'],
			],
		});
	});

	it('names the predecessor ID when no note has it', () => {
		const r = report([note('3-Topic'), note('3a-A', '3-Topic'), note('3c-C')]);
		expect(lines(r).sorted).toEqual([
			[
				'3c-C',
				`Orphan: predecessor "3b" doesn't exist · N3`,
				'Missing previous link: should link to "3b" · C2',
			],
		]);
	});

	it('says to quote an unquoted previous link', () => {
		const notes = [note('3a-A'), { ...note('3b-B'), previous: [['3a-A']] }];
		expect(lines(report(notes)).sorted).toEqual([
			[
				'3b-B',
				"Missing previous link: should link to 3a-A; quote the [[link]] in the previous property · C2",
			],
		]);
	});

	it('lists every previous link target in a mismatch', () => {
		const r = report([note('3-Topic'), note('3a-A', ['3-Topic', 'Elsewhere'])]);
		expect(lines(r).sorted).toEqual([
			['3a-A', 'Previous link mismatch: links to 3-Topic and "Elsewhere", should link to 3-Topic · C3'],
		]);
	});

	it('shows a duplicate ID under every note sharing it, naming the others', () => {
		const r = report([note('3-A'), note('3-B'), note('3-C')]);
		expect(lines(r).sorted).toEqual([
			['3-A', 'Duplicate ID: ID also used by 3-B and 3-C · N2'],
			['3-B', 'Duplicate ID: ID also used by 3-A and 3-C · N2'],
			['3-C', 'Duplicate ID: ID also used by 3-A and 3-B · N2'],
		]);
	});

	it('lists three or more notes as "a, b and c"', () => {
		const r = report([note('3-A'), note('3-B'), note('3-C'), note('3-D')]);
		expect(lines(r).sorted[0]).toEqual(['3-A', 'Duplicate ID: ID also used by 3-B, 3-C and 3-D · N2']);
	});

	it('orders notes by Dotted Folgezettel ID (R11)', () => {
		const ids = ['10', '3za', '9a', '3a.1', '3z', '3a1', '3a..1', '3a2', '3a'];
		// Every note is a duplicate, so each one has an issue.
		const notes = ids.flatMap((id) => [note(`${id}-X`), note(`${id}-Y`)]);
		const order = report(notes).sorted.map((g) => g.name.split('-')[0]);
		expect([...new Set(order)]).toEqual(['3a', '3a1', '3a2', '3a.1', '3a..1', '3z', '3za', '9a', '10']);
	});

	it('puts issues within a note in rule order', () => {
		const r = report([note('3-A'), note('3-B'), note('3a.1-X'), note('3a.1-Y', 'Nowhere')]);
		const y = r.sorted.find((g) => g.name === '3a.1-Y');
		expect(y?.issues.map((i) => i.rule)).toEqual(['N2', 'N3', 'N4', 'C3']);
	});

	it('puts issues within a note in rule order, whatever order they come in', () => {
		const notes = [note('3-A'), note('3-B'), note('3a.1-X'), note('3a.1-Y', 'Nowhere')];
		const r = buildReport(notes, lintMainNotes(notes, TITLE_HEADING_ON).reverse(), ALL_NOTES);
		const y = r.sorted.find((g) => g.name === '3a.1-Y');
		expect(y?.issues.map((i) => i.rule)).toEqual(['N2', 'N3', 'N4', 'C3']);
	});

	it('words a malformed ID in a filename with no title', () => {
		expect(lines(report([note('3A')])).unsortable).toEqual([
			['3A', `Malformed ID: "3A" isn't a valid Dotted Folgezettel ID · N1`],
		]);
	});

	it('gives each issue its rule summary and an empty actions list', () => {
		const [issue] = report([note('Loose')]).unsortable[0]?.issues ?? [];
		expect(issue).toMatchObject({
			ruleSummary: "A main note's filename starts with a valid Dotted Folgezettel ID.",
			actions: [],
		});
	});

	it('counts lint issues and notes', () => {
		const r = report([note('3-A'), note('3-B'), note('3c-C')]);
		expect([r.issueCount, r.noteCount, r.summary]).toEqual([4, 3, '4 lint issues in 3 notes']);
	});

	it('says "No lint issues" when the folder is clean', () => {
		const r = report([note('3-Topic'), note('3a-A', '3-Topic')]);
		expect(r).toEqual({
			scope: { kind: 'all' },
			scopeName: 'All notes',
			unsortable: [],
			sorted: [],
			subfolder: [],
			issues: [],
			issueCount: 0,
			noteCount: 0,
			summary: 'No lint issues',
			idFirstHint: null,
			elsewhereHint: null,
		});
	});

	it('lists notes in a subfolder in their own section, by path, last', () => {
		const sub = (basename: string): CompassNoteInput => ({ ...note(basename), path: `Main/Sub/${basename}.md`, inSubfolder: true });
		const r = report([sub('Loose'), sub('3a-A'), note('3b-B', '3a-A')]);
		expect(r.subfolder.map((g) => [g.name, ...g.issues.map((i) => `${i.name}: ${text(i.detailParts)} · ${i.rule}`)])).toEqual([
			['3a-A', "Note in a subfolder: isn't linted; move it to the top level of the main notes folder to lint it · N5"],
			['Loose', "Note in a subfolder: isn't linted; move it to the top level of the main notes folder to lint it · N5"],
		]);
		expect(r.unsortable).toEqual([]);
		expect(r.sorted.map((g) => g.name)).toEqual(['3b-B']);
		expect(r.issues.at(-1)?.kind).toBe('in-subfolder');
		expect(r.idFirstHint).toBeNull();
	});

	describe('idFirstHint', () => {
		it('asks to fix ID issues first when notes with a valid ID also have issues', () => {
			const r = report([note('3A-Bad'), note('3b-B', '3A-Bad')]);
			expect(r.idFirstHint).toBe(
				'Fix these first: they may be the cause of other issues listed below',
			);
		});

		it.each([
			['only ID issues', [note('3A-Bad'), note('Loose')]],
			['no ID issues', [note('3c-C')]],
		])('is absent with %s', (_, notes) => {
			expect(report(notes).idFirstHint).toBeNull();
		});
	});

	describe('single-note scope', () => {
		const notes = [
			note('3-Topic'),
			note('3a-A', '3-Topic'),
			note('3b-B', '3a-A'),
			note('3b-Other', '3a-A'),
			note('3d-D', '3c'),
		];
		const scope = (basename: string): LintScope => ({ kind: 'note', path: `Main/${basename}.md` });

		it("shows only the note's lint issues, including ones that depend on other notes", () => {
			const r = report(notes, scope('3b-B'));
			expect(lines(r)).toEqual({
				unsortable: [],
				sorted: [['3b-B', 'Duplicate ID: ID also used by 3b-Other · N2']],
			});
		});

		it('finds an orphan by looking at the whole folder', () => {
			const r = report(notes, scope('3d-D'));
			expect(lines(r).sorted).toEqual([['3d-D', `Orphan: predecessor "3c" doesn't exist · N3`]]);
		});

		it('names the note as the scope and counts only its issues', () => {
			const r = report(notes, scope('3b-Other'));
			expect([r.scopeName, r.issueCount, r.noteCount, r.summary]).toEqual([
				'3b-Other',
				1,
				1,
				'1 lint issue',
			]);
		});

		it("lists the note's issues without its group", () => {
			const r = report(notes, scope('3b-B'));
			expect(r.issues).toEqual(r.sorted[0]?.issues);
		});

		it('says "No lint issues" for a clean note in a folder with issues', () => {
			const r = report(notes, scope('3a-A'));
			expect([r.unsortable, r.sorted, r.summary]).toEqual([[], [], 'No lint issues']);
		});

		describe('elsewhereHint', () => {
			const withIdIssues = [...notes, note('3C-Bad'), note('Loose'), note('Other loose')];

			it('counts other notes with ID issues when the note has issues', () => {
				expect(report(withIdIssues, scope('3d-D')).elsewhereHint).toBe(
					'3 notes elsewhere have ID issues, which may cause these',
				);
				expect(report([...notes, note('Loose')], scope('3d-D')).elsewhereHint).toBe(
					'1 note elsewhere has an ID issue, which may cause these',
				);
			});

			it('is absent for a clean note, with no ID issues elsewhere, and in all-notes scope', () => {
				expect(report(withIdIssues, scope('3a-A')).elsewhereHint).toBeNull();
				expect(report(notes, scope('3d-D')).elsewhereHint).toBeNull();
				expect(report(withIdIssues, scope('Loose')).elsewhereHint).toBe(
					'2 notes elsewhere have ID issues, which may cause these',
				);
				expect(report(withIdIssues).elsewhereHint).toBeNull();
			});

			it('leaves out notes in a subfolder, which have no ID issues', () => {
				const sub: CompassNoteInput = { ...note('Loose'), path: 'Main/Sub/Loose.md', inSubfolder: true };
				expect(report([...notes, sub], scope('3d-D')).elsewhereHint).toBeNull();
			});
		});
	});
});

describe('detailParts', () => {
	const ref = (name: string) => ({ path: `Main/${name}.md`, name });
	const partsOf = (r: LintReport, noteName: string) =>
		[...r.unsortable, ...r.sorted]
			.find((g) => g.name === noteName)
			?.issues.map((i) => i.detailParts);

	it('links duplicate partners', () => {
		const r = report([note('3-T'), note('3a-A', '3-T'), note('3a-B', '3-T'), note('3a-C', '3-T')]);
		expect(partsOf(r, '3a-A')).toEqual([
			['ID also used by ', ref('3a-B'), ' and ', ref('3a-C')],
		]);
	});

	it('links existing predecessors, but not a missing predecessor ID', () => {
		const r = report([note('3-T'), note('3a-A'), note('3c-C')]);
		expect(partsOf(r, '3a-A')).toEqual([['should link to ', ref('3-T')]]);
		expect(partsOf(r, '3c-C')).toEqual([
			[`predecessor "3b" doesn't exist`],
			['should link to ', '"3b"'],
		]);
	});

	it('links previous link targets that name a main note, and the predecessor', () => {
		const r = report([note('3-T'), note('3a-A', '3-T'), note('3b-B', ['3-T', 'Nowhere'])]);
		expect(partsOf(r, '3b-B')).toEqual([
			['links to ', ref('3-T'), ' and ', '"Nowhere"', ', should link to ', ref('3a-A')],
		]);
	});

	it('suggests renaming only when the one previous link names an existing main note', () => {
		const r = report([
			note('3-T'),
			note('3a-A', '3-T'),
			note('3b-New', '3a-A'),
			note('3c-Old', '3b-New'),
			note('3b1-Child', '3c-Old'),
			note('3d-D', 'Nowhere'),
		]);
		expect(partsOf(r, '3b1-Child')).toEqual([
			[
				'links to ',
				ref('3c-Old'),
				', should link to ',
				ref('3b-New'),
				', or rename this note if its parent moved',
			],
		]);
		expect(partsOf(r, '3d-D')).toEqual([['links to ', '"Nowhere"', ', should link to ', ref('3c-Old')]]);
	});

	it('words a missing heading and a heading on a note with no title', () => {
		const r = report([note('3-T'), note('3a-A', '3-T', null), note('3b', '3a-A', 'B')]);
		expect(partsOf(r, '3a-A')).toEqual([['no heading, should be "A"']]);
		expect(partsOf(r, '3b')).toEqual([['heading "B", but the filename has no title']]);
	});

	it('words a first heading that is not a # heading', () => {
		const sub: CompassNoteInput = { ...note('3-T'), heading: { text: 'Section', level: 2 } };
		const r = report([sub]);
		expect(partsOf(r, '3-T')).toEqual([['first heading "Section" isn\'t a # heading, should be "# T"']]);
	});
});

describe('basenameOf', () => {
	it('drops the folder and only a final .md extension', () => {
		expect(basenameOf('Main/Sub/3a-Notes.md files.md')).toBe('3a-Notes.md files');
	});
});

describe('countText', () => {
	it.each([
		[0, 0, 'No lint issues'],
		[1, 1, '1 lint issue in 1 note'],
		[2, 1, '2 lint issues in 1 note'],
		[3, 2, '3 lint issues in 2 notes'],
	])('%i issues in %i notes → %s', (issues, notes, text) => {
		expect(countText(issues, notes)).toBe(text);
	});

	it('leaves out the note count when not given', () => {
		expect([countText(0), countText(1), countText(2)]).toEqual(['No lint issues', '1 lint issue', '2 lint issues']);
	});
});
