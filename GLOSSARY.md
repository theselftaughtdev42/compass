# Compass

Compass helps keep a Dotted Folgezettel Zettelkasten in Obsidian in order: every main note has a place in a sequence, and that sequence follows fixed rules.

## Notes

**Main note**:
A fully formed note at the top level of the main notes folder, which is intended to be flat. Every main note must carry a Dotted Folgezettel ID; notes outside the folder, or in one of its subfolders, are never main notes, whatever their filename.
_Avoid_: Zettel, permanent note

**Topic head note**:
An optional main note whose ID is a bare root (e.g. `3`). It introduces a chain.

**Standalone note**:
A main note in chain 0. It has no wider context yet, so it has no place in a sequence: it never needs a predecessor or a previous link, and any it has are left unchecked. Its ID and previous link start to count once it moves into a chain.

## Dotted Folgezettel IDs

**Dotted Folgezettel**:
The ID notation Compass checks: a flavour of Folgezettel in which dots mark additional branches off the same parent (`3a.1`), so a note can start more than one separate branch.
_Avoid_: Folgezettel, dot-notation Folgezettel

**Dotted Folgezettel ID**:
The identifier that fixes a main note's position in the sequence, e.g. `3a.1b`.
_Avoid_: Folgezettel ID, Zettel ID, note number, ID number

**Segment**:
One run of letters or digits inside a Dotted Folgezettel ID. After the root, segments alternate between letters and numbers. A letter segment may hold several letters (`za` is one segment).

**Root**:
The first segment of a Dotted Folgezettel ID, always a number. It names the chain.

**Chain**:
All main notes whose IDs share the same root.
_Avoid_: Topic, tree

**Next note**:
The note directly after a given note in its sequence: its last segment one higher (`3a` → `3b`). A bare root's next note is the first note of its chain (`3` → `3a`). A segment at its largest value has none.
_Avoid_: Sibling

**Last note**:
A note whose next note doesn't exist yet. A new next note is only added to a last note, and a note only branches once it is no longer one.
_Avoid_: End of sequence

**Branch**:
A line of thought off an existing note. It starts with a note that adds a segment to that note's ID (`3a` → `3a1`) and includes the notes after it (`3a2`, `3a3`) and all their descendants.
_Avoid_: Child, sub-note

**Dotted branch**:
An additional branch off the same parent. Each dot before the new segment counts one more additional branch (`3a.1` is the 2nd branch from `3a`, `3a..1` the 3rd). A dotted branch is only used once the first note of the branch with one fewer dot exists.

**Parent**:
The note a branch grows from.

**Predecessor**:
The note directly before a given note, whether or not it exists: the note with its last segment one lower (`3c` → `3b`), or its parent if that segment is at its first value (`3a1` → `3a`). A bare root has no predecessor.
_Avoid_: Previous note

**Lineage**:
The run of predecessors from a note back to its root (`3a.2b → 3a.2a → 3a.2 → 3a.1 → 3a → 3`).
_Avoid_: Heritage, ancestry

**Previous link**:
A link in a main note's properties pointing to its predecessor, kept so Obsidian's graph shows sequences. It mirrors the ID and never overrides it.

**Chain 0**:
The catch-all chain (root `0`) for main notes that don't have a wider context yet. Its notes are standalone notes, so an unrelated note never needs a root of its own.

## Linting

**Lint run**:
One lint of the whole main notes folder: its main notes, their lint issues and when it ran. With no main notes folder set, the store lints nothing and keeps no run. A lint run that finds the main notes folder missing leaves no run, so no lint issues are reported for a folder that isn't there.

**Lint store**:
The plugin's one holder of lint state: the latest lint run, a missing main notes folder, and whether the run is stale. With no main notes folder set it lints nothing and holds no run. It lints automatically or on request, and every lint surface, such as the Compass panel, shows what it holds rather than linting itself.

**Stale**:
Said of a lint run when a main note or setting has changed since it ran and **Lint automatically** is off.
_Avoid_: Dirty

## Lint issues

**Lint issue**:
A way a main note breaks the note rules. Sequence problems (orphan, skipped branch, duplicate ID, malformed ID) are one kind.
_Avoid_: Error, violation, sequence problem

**Skipped branch**:
A dotted branch whose branch with one fewer dot has no first note (e.g. `3a.1` with no `3a1`, even if `3a2` exists).

**Duplicate ID**:
Two or more main notes sharing the same Dotted Folgezettel ID.

**Previous link mismatch**:
A previous link that points somewhere other than the note's predecessor, including a note that has a previous link but no predecessor. A standalone note's previous link is never a mismatch.

**Missing ID**:
A main note whose filename carries no Dotted Folgezettel ID: it doesn't start with a digit.

**Note in a subfolder**:
A note in a subfolder of the main notes folder, at any depth. It isn't a main note, so it isn't linted: this is the only issue it gets, and it counts for no other note's issues. Applies when the main notes folder is the vault root too.

**Missing previous link**:
A main note with a predecessor but no previous link. An unquoted `previous: [[3a-Title]]` is not a link. Excused: a standalone note, and a note whose predecessor is a topic head note that doesn't exist (`3a` or `3.a` with no `3`).

**Title mismatch**:
A main note whose heading differs from the title part of its filename. Only checked when the optional **Title heading** check (O1) is on. Its heading is its first heading, and with **Only count # headings** on only if that is a `#` heading. A note with a title but no heading is a title mismatch when **Title heading** is **Required**, but not when it is **If present**. A heading that still includes the ID (`# 3a-Title`) is a title mismatch unless **Allow ID in heading** is on. A note with no title (`3a`) passes only with no heading.

**Malformed ID**:
A Dotted Folgezettel ID that breaks the ID syntax rules (e.g. two letter segments in a row, uppercase letters). Any filename starting with a digit is taken to carry an ID, so `3A` and `03-Title` are malformed, not missing.
_Avoid_: Invalid ID, bad ID

**Orphan**:
A main note with a well-formed ID whose predecessor doesn't exist (e.g. `1e2b` with no `1e2a`). A bare root never needs to exist, so a missing root alone doesn't make a note an orphan.
_Avoid_: Gap, missing note
