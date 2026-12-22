# Compass rules

Status: draft.

Compass extends the [Dotted Folgezettel standard](../../packages/core/spec/dotted-folgezettel-ids.md) with rules of its own, which exist because of Obsidian. Its main notes link to their predecessor in a `previous` property, so Obsidian's graph view shows each sequence. The **C rules** (C1–C3) check those links. Compass lints main notes against the standard's N rules and any O rules that are on, then against these.

This is the source of truth for the C rules and for the order Compass reports lint issues in. Rule numbers R, N and O refer to the standard, and terms follow the [Compass glossary](../../GLOSSARY.md) and the [standard's glossary](../../packages/core/spec/GLOSSARY.md). Every example is also in [`compass-examples.json`](compass-examples.json), which the test suite runs together with the standard's lint, so the examples here cannot drift from the code. Its lint examples follow the standard's conventions, and a note gives its `previous` value as YAML parses it. If you change a rule, update this file and its examples.

The key words MUST, MUST NOT and MAY are used as in RFC 2119.

## Rules

The C rules apply to the same notes the N rules do. They skip a note with a missing or malformed ID (N1), a note in a subfolder (N5) and a standalone note: a standalone note has no place in a sequence, so any previous link it has is not checked until the note moves into a chain. A note in a subfolder is never a predecessor or a previous link target.

### C1. Previous link value

A note's previous link is its `previous` property. Lint reads the link target from:

- a wikilink: `[[3a-Title]]`;
- plain text: `3a-Title`;
- a list of either, as Obsidian's list property writes.

Either form ignores any alias, heading, folder and `.md`: `[[Main Notes/3a-Title.md|alias]]` and `Main Notes/3a-Title.md` both give `3a-Title`.

A wikilink MUST be quoted: `previous: "[[3a-Title]]"`. Unquoted, YAML parses `previous: [[3a-Title]]` as a list holding a list, which Obsidian doesn't read as a link, so it counts as no link. Obsidian quotes links it writes itself.

An empty value, an empty link (`[[]]`) and anything other than text or a list count as no link.

C1 has no lint issue of its own: C2 and C3 use the links it reads.

### C2. Previous link required

Every note with a predecessor MUST have a previous link, or it is a *missing previous link*. Excused:

- a bare root, which has no predecessor;
- a note whose predecessor is a bare root that doesn't exist (`3a` or `3.a` with no `3`);
- a standalone note, which has no place in a sequence.

This ensures Obsidian's graph view displays correct connections.

### C3. Previous link matches

A previous link MUST point to the note's predecessor, or it is a *previous link mismatch*:

- If the predecessor exists, the link MUST match its filename exactly.
- If the predecessor doesn't exist, the link MUST carry the predecessor's ID (`[[3-Head]]` on `3a` with no `3`). The title part is not checked.
- A note with no predecessor (a bare root) MUST NOT have a previous link.
- A note has one predecessor, so more than one previous link is a mismatch.

A standalone note is exempt: any previous link it has is not checked until the note moves into a chain.

When a note's only previous link points to an existing main note, the link may be right and the note's own ID stale: a renumbering moved its parent but not the note. Relinking would then attach the note to the wrong parent, so the mismatch also suggests renaming the note, and a fix MUST NOT rewrite such a link automatically.

## Report order

Lint lists issues on notes without a valid ID (N1) first. Such a note is missing from the sequence, so it can cause orphans, skipped branches and previous link mismatches in the notes that follow it: `3A-Title` meant as `3a` makes `3b` and `3a1` orphans, and their links to it mismatches. Fixing the ID first often clears those knock-on issues. The other notes follow in sort order (R11), then notes in a subfolder (N5) by path.

A note's own issues are listed in rule order: N1–N5, then C2 and C3, then O1.
