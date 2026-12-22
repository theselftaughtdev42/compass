# Compass

Compass helps keep a Dotted Folgezettel Zettelkasten in Obsidian in order: every main note has a place in a sequence, and that sequence follows fixed rules.

This glossary holds Compass's own terms. The standard's terms (main note, Dotted Folgezettel ID, chain, predecessor, lint issue, orphan, …) are in the [Dotted Folgezettel glossary](packages/core/spec/GLOSSARY.md). Rule IDs C1–C3 refer to the [Compass rules](docs/spec/compass-rules.md).

## Previous links

**Previous link**:
A link in a main note's `previous` property pointing to its predecessor, kept so Obsidian's graph shows sequences. It mirrors the ID and never overrides it. A standalone note's previous link is left unchecked until the note moves into a chain (C1).

## Linting

**Lint run**:
One lint of the whole main notes folder: its main notes, their lint issues and when it ran. With no main notes folder set, the store lints nothing and keeps no run. A lint run that finds the main notes folder missing leaves no run, so no lint issues are reported for a folder that isn't there.

**Lint store**:
The plugin's one holder of lint state: the latest lint run, a missing main notes folder, and whether the run is stale. With no main notes folder set it lints nothing and holds no run. It lints automatically or on request, and every lint surface, such as the Compass panel, shows what it holds rather than linting itself.

**Stale**:
Said of a lint run when a main note or setting has changed since it ran and **Lint automatically** is off.
_Avoid_: Dirty

## Lint issues

Compass reports the standard's lint issues and these two of its own.

**Missing previous link**:
A main note with a predecessor but no previous link. An unquoted `previous: [[3a-Title]]` is not a link. Excused: a standalone note, and a note whose predecessor is a topic head note that doesn't exist (`3a` or `3.a` with no `3`) (C2).

**Previous link mismatch**:
A previous link that points somewhere other than the note's predecessor, including a note that has a previous link but no predecessor. A standalone note's previous link is never a mismatch (C3).
