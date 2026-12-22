# Dotted Folgezettel

The terms of the Dotted Folgezettel standard, as its spec ([`dotted-folgezettel-ids.md`](dotted-folgezettel-ids.md)) uses them. They hold for any tool that applies the standard. Rule IDs (R, N, O) refer to that spec.

## Notes

**Main notes folder**:
The folder whose Markdown files at the top level are the main notes. It is flat (N5).

**Main note**:
A fully formed note: a Markdown file at the top level of the main notes folder. Every main note must carry a Dotted Folgezettel ID (N1). A file outside the folder, or in one of its subfolders, is never a main note, whatever its filename.
_Avoid_: Zettel, permanent note

**Topic head note**:
An optional main note whose ID is a bare root (e.g. `3`). It introduces a chain (R1).

**Standalone note**:
A main note in chain 0. It has no wider context yet, so it has no place in a sequence: it never needs a predecessor, so it is never an orphan or a skipped branch. Its place starts to count once it moves into a chain.

## Dotted Folgezettel IDs

**Dotted Folgezettel**:
A flavour of Folgezettel in which dots mark additional branches off the same parent (`3a.1`), so a note can start more than one separate branch.
_Avoid_: Folgezettel, dot-notation Folgezettel

**Dotted Folgezettel ID**:
The identifier that fixes a main note's position in the sequence, e.g. `3a.1b` (R1–R4).
_Avoid_: Folgezettel ID, Zettel ID, note number, ID number

**Segment**:
One run of letters or digits inside a Dotted Folgezettel ID. After the root, segments alternate between letters and numbers. A letter segment may hold several letters (`za` is one segment) (R2).

**Root**:
The first segment of a Dotted Folgezettel ID, always a number. It names the chain (R1).

**Chain**:
All main notes whose IDs share the same root.
_Avoid_: Topic, tree

**Chain 0**:
The catch-all chain (root `0`) for main notes that don't have a wider context yet. Its notes are standalone notes, so an unrelated note never needs a root of its own.

**Next note**:
The note directly after a given note in its sequence: its last segment one higher (`3a` → `3b`). A bare root's next note is the first note of its chain (`3` → `3a`). A segment at its largest value has none (R6).
_Avoid_: Sibling

**Last note**:
A note whose next note doesn't exist yet. A new next note is only added to a last note, and a note only branches once it is no longer one.
_Avoid_: End of sequence

**Branch**:
A line of thought off an existing note. It starts with a note that adds a segment to that note's ID (`3a` → `3a1`) and includes the notes after it (`3a2`, `3a3`) and all their descendants (R7).
_Avoid_: Child, sub-note

**Dotted branch**:
An additional branch off the same parent. Each dot before the new segment counts one more additional branch (`3a.1` is the 2nd branch from `3a`, `3a..1` the 3rd). A dotted branch is only used once the first note of the branch with one fewer dot exists (R8, R9).

**Parent**:
The note a branch grows from.

**Predecessor**:
The note directly before a given note, whether or not it exists: the note with its last segment one lower (`3c` → `3b`), or its parent if that segment is at its first value (`3a1` → `3a`). A bare root has no predecessor (R10).
_Avoid_: Previous note

**Lineage**:
The run of predecessors from a note back to its root (`3a.2b → 3a.2a → 3a.2 → 3a.1 → 3a → 3`).
_Avoid_: Heritage, ancestry

## Lint issues

**Lint issue**:
A way a main note breaks the standard's note rules (N1–N5) or an optional check that is on (O1). Sequence problems (orphan, skipped branch, duplicate ID, malformed ID) are one kind.
_Avoid_: Error, violation, sequence problem

**Missing ID**:
A main note whose filename carries no Dotted Folgezettel ID: it doesn't start with a digit (N1).

**Malformed ID**:
A Dotted Folgezettel ID that breaks the ID syntax rules (e.g. two letter segments in a row, uppercase letters). Any filename starting with a digit is taken to carry an ID, so `3A` and `03-Title` are malformed, not missing (N1).
_Avoid_: Invalid ID, bad ID

**Duplicate ID**:
Two or more main notes sharing the same Dotted Folgezettel ID (N2).

**Orphan**:
A main note with a well-formed ID whose predecessor doesn't exist (e.g. `1e2b` with no `1e2a`). A bare root never needs to exist, so a missing root alone doesn't make a note an orphan (N3).
_Avoid_: Gap, missing note

**Skipped branch**:
A dotted branch whose branch with one fewer dot has no first note (e.g. `3a.1` with no `3a1`, even if `3a2` exists) (N4).

**Note in a subfolder**:
A Markdown file in a subfolder of the main notes folder, at any depth. It isn't a main note, so no other rule applies to it: this is its only issue, and it counts for no other note's issues. Applies when the main notes folder is the top of the whole collection too (N5).

**Title mismatch**:
A main note whose heading differs from the title part of its filename. Only checked when the optional **Title heading** check (O1) is on. Its heading is its first heading, and with **Only count # headings** on only if that is a `#` heading. A note with a title but no heading is a title mismatch when **Title heading** is **Required**, but not when it is **If present**. A heading that still includes the ID (`# 3a-Title`) is a title mismatch unless **Allow ID in heading** is on. A note with no title (`3a`) passes only with no heading.
