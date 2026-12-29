/** The place beside a main note that another note could take, kept free of `obsidian` imports so it can be tested. */
import { planBranch, planNextNote } from 'dotted-folgezettel';

/** A place beside a main note: its next note, or a branch off it. The start of a new chain is a place too, but beside no note. */
export interface PlaceBeside {
	kind: 'next' | 'branch';
	id: string;
}

/**
 * The next note after the main note named `name` if it is a last note, else its next free branch. Null if it
 * has no valid ID. `ids` are the IDs of every main note.
 */
export function placeBeside(name: string, ids: ReadonlySet<string>): PlaceBeside | null {
	const next = planNextNote(name, ids);
	if (next.ok) return { kind: 'next', id: next.id };
	const branch = planBranch(name, ids);
	return branch.ok ? { kind: 'branch', id: branch.id } : null;
}
