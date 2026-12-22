/**
 * Dotted Folgezettel ID syntax and sequence rules.
 * Source of truth: docs/spec/dotted-folgezettel-ids.md (rule numbers R1–R11).
 */

export type SegmentKind = 'number' | 'letter';

export interface Segment {
	kind: SegmentKind;
	/** 1-based ordinal: `1` → 1, `a` → 1, `z` → 26, `za` → 27. */
	value: number;
	/** Dots before the segment; each marks one more branch from the same parent. */
	dots: number;
}

export interface DottedFolgezettelId {
	/** Chain number; `0` is the catch-all chain. */
	root: number;
	/** Segments after the root, alternating letter → number → letter. */
	segments: Segment[];
}

// The 15-digit caps (R1, R2) keep every value a safe integer; letters share the limit.
const ROOT_PATTERN = /^(0|[1-9]\d{0,14})/;

/** The largest root within its 15-digit limit (R1). */
export const MAX_ROOT = 999_999_999_999_999;
// Stryker disable next-line Regex: parseId drops a match's length from the front, so text skipped before a match is read again and fails.
const SEGMENT_PATTERN = /^(\.*)(z{0,14}[a-z]|[1-9]\d{0,14})/;

/** Parses an ID such as `3a.1b`. Returns null if it breaks the syntax rules. */
export function parseId(text: string): DottedFolgezettelId | null {
	const rootMatch = ROOT_PATTERN.exec(text);
	if (!rootMatch) return null;
	const root = Number(rootMatch[0]);
	const segments: Segment[] = [];
	let rest = text.slice(rootMatch[0].length);
	let expected: SegmentKind = 'letter';

	while (rest.length > 0) {
		const match = SEGMENT_PATTERN.exec(rest);
		if (!match) return null;
		// Stryker disable next-line StringLiteral: both groups always take part in a match, so neither is undefined.
		const dots = match[1] ?? '';
		// Stryker disable next-line StringLiteral: both groups always take part in a match, so neither is undefined.
		const body = match[2] ?? '';
		const kind: SegmentKind = /\d/.test(body) ? 'number' : 'letter';
		if (kind !== expected) return null;
		segments.push({
			kind,
			value: kind === 'number' ? Number(body) : lettersToValue(body),
			dots: dots.length,
		});
		rest = rest.slice(match[0].length);
		expected = kind === 'letter' ? 'number' : 'letter';
	}
	return { root, segments };
}

export function formatId(id: DottedFolgezettelId): string {
	return (
		String(id.root) +
		id.segments
			.map(
				(s) =>
					'.'.repeat(s.dots) +
					(s.kind === 'number' ? String(s.value) : valueToLetters(s.value)),
			)
			.join('')
	);
}

export function isBareRoot(id: DottedFolgezettelId): boolean {
	return id.segments.length === 0;
}

/** A note in chain 0, which has no wider context yet and no place in a sequence. */
export function isStandalone(id: DottedFolgezettelId): boolean {
	return id.root === 0;
}

/**
 * The note directly before this one: previous sibling if the last segment
 * isn't its first value, otherwise the parent. A bare root has none.
 */
export function predecessorOf(id: DottedFolgezettelId): DottedFolgezettelId | null {
	const last = id.segments[id.segments.length - 1];
	if (!last) return null;
	const head = id.segments.slice(0, -1);
	if (last.value > 1) {
		return { root: id.root, segments: [...head, { ...last, value: last.value - 1 }] };
	}
	return { root: id.root, segments: head };
}

/** The largest value a segment of each kind can hold within its 15-character limit (R2). */
const MAX_VALUE: Record<SegmentKind, number> = { number: MAX_ROOT, letter: 390 };

/**
 * The next note in the sequence (R6): the last segment one higher, keeping its dots. A bare root's
 * next note is the first note of its chain (`3` → `3a`). Null if the last segment is at its largest value.
 */
export function nextOf(id: DottedFolgezettelId): DottedFolgezettelId | null {
	const last = id.segments[id.segments.length - 1];
	if (!last) return { root: id.root, segments: [{ kind: 'letter', value: 1, dots: 0 }] };
	if (last.value >= MAX_VALUE[last.kind]) return null;
	return { root: id.root, segments: [...id.segments.slice(0, -1), { ...last, value: last.value + 1 }] };
}

/**
 * The first note of a branch off this note (R7, R8): the 1st branch with `extra` = 0, the
 * (`extra` + 1)th otherwise. A bare root's undotted first segment is its next note, so its
 * branches start with a dot (`3` → `3.a`).
 */
export function branchOf(id: DottedFolgezettelId, extra = 0): DottedFolgezettelId {
	const last = id.segments[id.segments.length - 1];
	const kind: SegmentKind = last?.kind === 'letter' ? 'number' : 'letter';
	const dots = extra + (last ? 0 : 1);
	return { root: id.root, segments: [...id.segments, { kind, value: 1, dots }] };
}

/**
 * For a dotted branch's first note (e.g. `3a.1`), the first note of the branch
 * with one fewer dot, which must exist first (`3a1`). Null otherwise.
 */
export function requiredEarlierBranchOf(id: DottedFolgezettelId): DottedFolgezettelId | null {
	const last = id.segments[id.segments.length - 1];
	if (!last || last.dots === 0 || last.value !== 1) return null;
	return {
		root: id.root,
		segments: [...id.segments.slice(0, -1), { ...last, dots: last.dots - 1 }],
	};
}

/** Depth-first order, dotted branches after undotted ones, letters by value. */
export function compareIds(a: DottedFolgezettelId, b: DottedFolgezettelId): number {
	if (a.root !== b.root) return a.root - b.root;
	for (const [i, sa] of a.segments.entries()) {
		const sb = b.segments[i];
		if (!sb) break;
		if (sa.dots !== sb.dots) return sa.dots - sb.dots;
		if (sa.value !== sb.value) return sa.value - sb.value;
	}
	return a.segments.length - b.segments.length;
}

/** Leading `z`s count 26 each (R5): `a` → 1, `z` → 26, `za` → 27, `zza` → 53. */
export function lettersToValue(letters: string): number {
	const leadingZs = letters.length - 1;
	return leadingZs * 26 + (letters.charCodeAt(leadingZs) - 96);
}

export function valueToLetters(value: number): string {
	const leadingZs = Math.floor((value - 1) / 26);
	return 'z'.repeat(leadingZs) + String.fromCharCode(97 + ((value - 1) % 26));
}
