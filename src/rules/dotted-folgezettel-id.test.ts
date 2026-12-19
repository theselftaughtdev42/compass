import { describe, expect, it } from 'vitest';
import examples from '../../docs/spec/examples.json';
import {
	branchOf,
	compareIds,
	DottedFolgezettelId,
	formatId,
	lettersToValue,
	nextOf,
	parseId,
	predecessorOf,
	requiredEarlierBranchOf,
	valueToLetters,
} from './dotted-folgezettel-id';

// Rule numbers refer to docs/spec/dotted-folgezettel-ids.md.

type Pair = [string, string | null];

function id(text: string): DottedFolgezettelId {
	const parsed = parseId(text);
	if (!parsed) throw new Error(`Expected valid ID: ${text}`);
	return parsed;
}

function pred(text: string): string | null {
	const p = predecessorOf(id(text));
	return p ? formatId(p) : null;
}

describe('R1–R4 syntax', () => {
	it.each(examples.valid)('accepts $id ($rule) and round-trips', ({ id: text }) => {
		expect(formatId(id(text))).toBe(text);
	});

	it.each(examples.invalid)('rejects "$id" ($rule)', ({ id: text }) => {
		expect(parseId(text)).toBeNull();
	});

	it('R2: treats a multi-letter run as one segment', () => {
		expect(id('3za').segments).toEqual([{ kind: 'letter', value: 27, dots: 0 }]);
	});

	it('R3: records dots on the segment they precede', () => {
		expect(id('3a..1').segments[1]).toEqual({ kind: 'number', value: 1, dots: 2 });
	});
});

describe('R5 letter values', () => {
	it.each(examples.letterValues as [string, number][])('%s ↔ %i', (letters, value) => {
		expect(lettersToValue(letters)).toBe(value);
		expect(valueToLetters(value)).toBe(letters);
	});
});

describe('R6 next note', () => {
	it.each(examples.next as Pair[])('%s → %s', (current, next) => {
		const n = nextOf(id(current));
		expect(n ? formatId(n) : null).toBe(next);
		if (next) expect(pred(next)).toBe(current);
	});
});

describe('R7 branch', () => {
	it.each(examples.branch as Pair[])('%s → %s', (parent, branch) => {
		expect(formatId(branchOf(id(parent)))).toBe(branch);
		expect(pred(branch ?? '')).toBe(parent);
	});

	it('R8: adds a dot for each further branch', () => {
		expect(formatId(branchOf(id('3a'), 2))).toBe('3a..1');
		expect(formatId(branchOf(id('3'), 1))).toBe('3..a');
	});
});

describe('R9 branch order', () => {
	it.each(examples.requiredEarlierBranch as Pair[])('%s requires %s', (text, expected) => {
		const r = requiredEarlierBranchOf(id(text));
		expect(r ? formatId(r) : null).toBe(expected);
	});
});

describe('R10 predecessor', () => {
	it.each(examples.predecessor as Pair[])('%s → %s', (text, expected) => {
		expect(pred(text)).toBe(expected);
	});

	it('follows the lineage example', () => {
		const lineage: string[] = [];
		let current: string | null = examples.lineage[0] ?? null;
		while (current) {
			lineage.push(current);
			current = pred(current);
		}
		expect(lineage).toEqual(examples.lineage);
	});
});

describe('R11 sort order', () => {
	it.each(examples.sortOrder.map((order) => [order.join(', '), order]))(
		'%s',
		(_, order) => {
			const shuffled = [...order].reverse();
			expect(shuffled.map(id).sort(compareIds).map(formatId)).toEqual(order);
		},
	);
});

describe('R11 alphabetical listing', () => {
	const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
	// Each branch is its parent plus the dots before its own segments.
	const branches: [string, 'letter' | 'number'][] = [
		['3', 'letter'],
		['3.', 'letter'],
		['3a', 'number'],
		['3a.', 'number'],
		['3z..', 'number'],
		['3za', 'number'],
		['3a1', 'letter'],
		['3zza.10', 'letter'],
		['3a..2.zz', 'number'],
	];

	it.each(branches)('lists the branch %s… in value order', (stem, kind) => {
		const other = kind === 'letter' ? ['1', '10', '.1', '..1', '1a', '1.za'] : ['a', 'za', '.a', '..a', 'a1', 'zz.10'];
		const note = (value: number) => stem + (kind === 'letter' ? valueToLetters(value) : String(value));
		const parent = stem.replace(/\.+$/, '');
		const before = (a: string, b: string) => {
			expect(parseId(a), a).not.toBeNull();
			expect(parseId(b), b).not.toBeNull();
			// Titles that would reverse the order if they were compared too early.
			for (const [titleA, titleB] of [['', ''], ['-Zebra', '-Apple'], ['-9 lives', ''], ['', '-Apple']]) {
				expect(collator.compare(a + titleA, b + titleB), `${a}${titleA} before ${b}${titleB}`).toBeLessThan(0);
			}
		};

		before(parent, note(1));
		for (let value = 1; value <= 80; value++) {
			const next = note(value + 1);
			before(note(value), next);
			for (const suffix of other) {
				before(note(value), note(value) + suffix);
				before(note(value) + suffix, next);
			}
		}
	});
});
