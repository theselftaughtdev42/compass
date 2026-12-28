# Compass

Compass helps keep a Dotted Folgezettel Zettelkasten in Obsidian in order: every main note has a place in a sequence, and that sequence follows fixed rules.

This glossary holds Compass's own terms. The standard's terms (main note, Dotted Folgezettel ID, chain, predecessor, lint issue, orphan, …) are in the [Dotted Folgezettel glossary](packages/core/spec/GLOSSARY.md). Rule IDs C1–C3 refer to the [Compass rules](docs/spec/compass-rules.md).

## Previous links

**Previous link**:
A link in a main note's `previous` property pointing to its predecessor, kept so Obsidian's graph shows sequences. It mirrors the ID and never overrides it.

## Sleeping notes

**Sleeping folder**:
The folder the user sets to hold their sleeping notes, in its subfolders too. A main note is never asleep, even when the main notes folder is inside the Sleeping folder.

**Sleeping note**:
A note, complete or not, that the user has set aside in the Sleeping folder because it has no justified place among the main notes yet. It isn't a main note, so it has no ID and is never linted. It stops sleeping when it is established. An inbox note differs: it hasn't been dealt with yet.
_Avoid_: Standalone note, waiting note

**Put to sleep**:
To move a note that isn't a main note into the Sleeping folder, changing nothing else about it.
_Avoid_: Archive, park

## Similar notes and places

**Similar note**:
A main note or sleeping note whose meaning is close to a given note's, as measured by Compass, whether or not they share words, links or tags. The given note can be any note in the vault except one already in a chain. Similarity is not a relationship: only the user decides that two notes are related, by linking them or putting them in the same chain.
_Avoid_: Related note, match, neighbour

**Similarity**:
How close two notes are in meaning, shown to the user as strong or weak.
_Avoid_: Closeness, relatedness

**Place**:
A position in the main notes a note could take: the next note after a last note, a branch, or the start of a new chain. A sleeping note has none.
_Avoid_: Location, slot

**Establish**:
To turn an existing note into a main note at a place the user picked: it gets the place's ID and previous link, and moves into the main notes folder. Making a note that didn't exist before is creating, not establishing.
_Avoid_: File, place (as a verb), promote

**Note index**:
What Compass keeps of each main note's and sleeping note's meaning, in the index folder at the top of the vault, so that notes can be compared without sending them again. It is made only while lint results are clean.
_Avoid_: Cache, database

## Linting

**Lint run**:
One lint of the whole main notes folder: its main notes and their lint issues. With no main notes folder set, the store lints nothing and keeps no run. A lint run that finds the main notes folder missing leaves no run, so no lint issues are reported for a folder that isn't there.

**Lint store**:
The plugin's one holder of lint state: the latest lint run, a missing main notes folder, and whether results are pending, clean, have issues or have no usable folder. It alone decides when to lint: once Obsidian has started, then after changes to main notes, their folder or settings. With no main notes folder set it lints nothing and holds no run. Every lint surface, such as the Compass panel, shows what it holds rather than linting itself.

## Lint issues

Compass reports the standard's lint issues and these two of its own.

**Missing previous link**:
A main note with a predecessor but no previous link. An unquoted `previous: [[3a-Title]]` is not a link. Excused: a note whose predecessor is a topic head note that doesn't exist (`3a` or `3.a` with no `3`) (C2).

**Previous link mismatch**:
A previous link that points somewhere other than the note's predecessor, including a note that has a previous link but no predecessor (C3).
