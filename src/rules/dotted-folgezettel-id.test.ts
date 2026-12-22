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

	it('R1: rejects text that only contains an ID after its start', () => {
		expect(parseId('xa1')).toBeNull();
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

	// Titles that would reverse the order if they were compared before the IDs.
	const titlePairs = [
		['', ''],
		['-Zebra', '-Apple'],
		['-9 lives', ''],
		['', '-Apple'],
	];

	it.each(branches)('lists the branch %s… in value order', (stem, kind) => {
		// Descendants of a note, in R11 order.
		const suffixes = kind === 'letter' ? ['1', '1a', '1.za', '10', '.1', '..1'] : ['a', 'a1', 'za', 'zz.10', '.a', '..a'];
		const note = (value: number) => stem + (kind === 'letter' ? valueToLetters(value) : String(value));
		const parent = stem.replace(/\.+$/, '');
		const listing = (suffixesOfEach: string[]) => {
			const order = [parent];
			for (let value = 1; value <= 80; value++) order.push(note(value), ...suffixesOfEach.map((s) => note(value) + s));
			order.push(note(81));
			return order;
		};

		const order = listing(suffixes);
		expect([...order].reverse().map(id).sort(compareIds).map(formatId)).toEqual(order);

		// Branches off the same note may list in either order, so each suffix gets its own list.
		for (const suffix of suffixes) {
			const order = listing([suffix]);
			// Every neighbouring pair gets each title pair, starting from an even or an odd position.
			for (const [titleA, titleB] of titlePairs) {
				for (const offset of [0, 1]) {
					const titled = order.map((text, i) => text + ((i + offset) % 2 === 0 ? titleA : titleB));
					expect([...titled].reverse().sort((a, b) => collator.compare(a, b))).toEqual(titled);
				}
			}
		}
	});
});
