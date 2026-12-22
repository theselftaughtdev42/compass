# Dotted Folgezettel ID notation

Status: draft.

Dotted Folgezettel is a flavour of classic Folgezettel. Classic IDs alternate numbers and letters (`3a1b`): adding a segment starts a branch (`3a` → `3a1`) and incrementing it continues that branch (`3a2`). A second, separate line of thought off `3a` has nowhere of its own to go. Dotted Folgezettel adds dots to give it one (`3a.1`), so each branch keeps its own sequence.

This is the source of truth for the syntax and sequence rules of Dotted Folgezettel IDs (R1–R11) and for the note rules that lint checks main notes against (N1–N8) and the optional checks a user can turn on (O1). Terms follow `GLOSSARY.md`. Every example is also in [`examples.json`](examples.json), or for the previous link rules (N5–N7) in [`compass-examples.json`](compass-examples.json), which the test suite runs, so the examples here cannot drift from the code. A lint example's note has its title as its `#` heading unless it gives one (`null` for no heading, `headingLevel` for a lower heading), and uses the default settings unless it gives `options`. A note marked `inSubfolder` sits in a subfolder of the main notes folder (N8). If you change a rule, update this file and its examples.

The key words MUST, MUST NOT and MAY are used as in RFC 2119.

## 1. Syntax

### Grammar (EBNF)

```ebnf
id           = root , [ letter-part ] ;
letter-part  = dots , letters , [ number-part ] ;
number-part  = dots , number , [ letter-part ] ;

root         = "0" | number ;
number       = nonzero-digit , { digit } ;     (* at most 15 digits *)
letters      = { "z" } , lower ;               (* at most 15 letters *)
dots         = { "." } ;

nonzero-digit = "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" ;
digit         = "0" | nonzero-digit ;
lower         = "a" | "b" | … | "z" ;
```

`letter-part` and `number-part` call each other, which is how the grammar enforces alternation, across dots too: `3a.b` and `3.1` are invalid. The 15-character limits (R1, R2) are in the comments, as EBNF can't express them.

### R1. Root

The first segment is the **root**: a number that names the chain. It MUST NOT have leading zeros and MUST have at most 15 digits. `0` is allowed and names chain 0, the catch-all for notes without a wider context yet.

A bare root (e.g. `3`) is a topic head note. It is optional.

### R2. Alternating segments

After the root, segments alternate letter → number → letter …, starting with a letter. No separator is needed because each segment changes type.

- A **letter segment** is zero or more `z`s followed by one lowercase letter `a`–`z`. Letters MUST be lowercase: `3A`, `3Za` and `3zA` are invalid, never read as `3a` or `3za`. A run of letters is always one segment: `za` is one segment, not two. Only `z` can be followed by another letter: `3aa` and `3ba` are invalid. A letter segment has at most 15 letters.
- A **number segment** is a positive integer with no leading zeros. `0` is not a valid number segment. A number segment has at most 15 digits.

### R3. Dots

Any segment after the root MAY be preceded by one or more dots, with no upper limit (`3a...1`). Dots MUST NOT appear before the root or at the end of an ID.

### R4. Canonical form

Each ID has exactly one spelling. Two IDs are the same ID only if their text is identical.

Invalid examples: `""`, `a`, `03`, `3A`, `3a01`, `3a0`, `3a.`, `.3a`, `3a-1`, `3a 1`, `1234567890123456` (16 digits), `3aa`, `3ab1c`, `3ba`, `3zaa`, `3zzzzzzzzzzzzzzzz` (16 letters).

## 2. Segment values

### R5. Values

Every segment after the root has a 1-based value. The first value of each type is `1` or `a`.

- Number segments count in decimal with no roll-over: `9` → `10`.
- Letter segments count `a`–`z` as 1–26, then keep the `z` and add a letter: `za` (27) … `zz` (52), `zza` (53). The value is 26 × the number of leading `z`s, plus the value of the last letter. This keeps letters in value order when IDs are sorted alphabetically (R11).

## 3. Sequence

**Main notes are permanent.** A main note records a thought as it was, so it keeps its ID, its place and its content. Compass doesn't delete, renumber or close gaps. To add a note between two others, branch off the earlier one. To revise or contradict a note, write a new note that links to it.

Moving a note out of its chain, including into chain 0, counts as deleting it from that chain. Moving a standalone note into a chain is how it gets a place, and is not a deletion.

### R6. Next note

Incrementing the last segment after the root gives the next note in the sequence: `3a` → `3b`, `3a1` → `3a2`, `3z` → `3za`, `3zz` → `3zza`.

A bare root's next note is the first note of its chain, `3` → `3a`; `4` names another chain.

A segment at the largest value its length limit allows (R2) has no next note. For letters that is 390: `3zzzzzzzzzzzzzzz` (15 letters) has no next note, because the next value, `3zzzzzzzzzzzzzzza`, has 16 letters and is invalid. For numbers it is 15 nines: `3a999999999999999` has no next note.

### R7. Branch

Appending a segment of the next type with its first value branches off a note: `3a` → `3a1`, `3a1` → `3a1a`.

On a bare root that note is its next note (R6), so the first branch off a bare root is dotted: `3` → `3.a`.

A branch is the whole line of thought: its first note, the notes after it and all their descendants. The `3a1` branch holds `3a1`, `3a2`, `3a2a` and so on.

### R8. Dotted branch

Dots only ever mean "nth branch". A segment with *n* dots starts the (*n* + 1)th branch from the same parent:

| ID      | Meaning              |
| ------- | -------------------- |
| `3a1`   | 1st branch from `3a` |
| `3a.1`  | 2nd branch from `3a` |
| `3a..1` | 3rd branch from `3a` |

### R9. Branch order

The first note of a dotted branch (last segment has *n* > 0 dots and its first value) MUST only exist once the first note of the branch with *n* − 1 dots exists: `3a.1` requires `3a1`, and `3a..1` requires `3a.1`. Other notes in that branch don't count: `3a.1` with `3a2` but no `3a1` still breaks it. Breaking this is a *skipped branch*.

Later notes in a dotted branch (`3a.2`) have no such requirement; R10 covers them.

### R10. Predecessor

- If the last segment is not its first value, decrement it, keeping its dots: `3a.2` → `3a.1`.
- Otherwise remove it along with its dots to get the parent: `3a..1` → `3a`, `3.a` → `3`.
- A bare root has no predecessor.

The **lineage** is the run of predecessors back to the root:

`3a.2b → 3a.2a → 3a.2 → 3a.1 → 3a → 3`

## 4. Order

### R11. Sort order

IDs sort depth-first. Compare roots by number, then segments position by position:

1. fewer dots first;
2. then lower value first;
3. if one ID is a prefix of the other, the shorter one comes first.

`3, 3a, 3a1, 3a2, 3a.1, 3a.2, 3a..1, 3b`

`3y, 3z, 3z1, 3z10, 3za, 3zz, 3zza`

Roots sort by number: `9a` comes before `10`.

The IDs of notes within a branch are also in this order under a numeric-aware alphabetical sort: each note comes before its descendants, and its descendants before the next note. Order between branches of the same parent is not guaranteed there: `3a.1` may come before `3a1`.

## 5. Note rules

These rules apply to main notes: the Markdown files at the top level of the main notes folder (N8). Each one that a note breaks is a lint issue, named as in `GLOSSARY.md`. One note can have several issues. A note with a missing or malformed ID gets no other issues, because the other rules need its ID.

Every note in chain 0 is a **standalone note**: it has no wider context yet, so it has no place in a sequence. N3, N4, N6 and N7 don't apply to it, whatever its ID or previous link. N1, N2 and any optional check that is on still do.

### N1. Filename

Compass applies these rules to Markdown files. The `.md` extension is not part of the ID or the title, and Obsidian's file explorer sorts without it.

A main note's filename (without `.md`) is `<id>-<title>`, or just `<id>` for a note with no title. An empty title (`3a-`) counts as no title. The ID is the text before the first `-`; the title MAY contain more dashes (`3a-Title - with dash`).

- If that text is a valid ID (R1–R4), the note has that ID.
- Otherwise, if the filename starts with a digit, it is trying to carry an ID: *malformed ID* (`3A-Title`, `3A`, `03`, `3a.`).
- Otherwise the note has no ID: *missing ID* (`Some note`, `Some note-with dash`, `-Title`).

### N2. Unique IDs

Two main notes MUST NOT share an ID (R4). Every note that shares one is a *duplicate ID*.

### N3. Predecessor exists

A note's predecessor (R10) MUST exist, or it is an *orphan*: `3c` with no `3b`. A bare root is optional (R1), so a missing topic head note never makes a note an orphan. A standalone note is never an orphan.

### N4. Branch order

A note that breaks R9 is a *skipped branch*: `3a.1` with no `3a1`. A standalone note is never a skipped branch.

### N5. Previous link value

A note's previous link is its `previous` property. Lint reads the link target from:

- a wikilink: `[[3a-Title]]`;
- plain text: `3a-Title`;
- a list of either, as Obsidian's list property writes.

Either form ignores any alias, heading, folder and `.md`: `[[Main Notes/3a-Title.md|alias]]` and `Main Notes/3a-Title.md` both give `3a-Title`.

A wikilink MUST be quoted: `previous: "[[3a-Title]]"`. Unquoted, YAML parses `previous: [[3a-Title]]` as a list holding a list, which Obsidian doesn't read as a link, so it counts as no link. Obsidian quotes links it writes itself.

An empty value, an empty link (`[[]]`) and anything other than text or a list count as no link.

### N6. Previous link required

Every note with a predecessor MUST have a previous link, or it is a *missing previous link*. Excused:

- a bare root, which has no predecessor;
- a note whose predecessor is a bare root that doesn't exist (`3a` or `3.a` with no `3`);
- a standalone note, which has no place in a sequence.

For apps like Obsidian, this ensures the graph view displays correct connections.

### N7. Previous link matches

A previous link MUST point to the note's predecessor, or it is a *previous link mismatch*:

- If the predecessor exists, the link MUST match its filename exactly.
- If the predecessor doesn't exist, the link MUST carry the predecessor's ID (`[[3-Head]]` on `3a` with no `3`). The title part is not checked.
- A note with no predecessor (a bare root) MUST NOT have a previous link.
- A note has one predecessor, so more than one previous link is a mismatch.

A standalone note is exempt: any previous link it has is not checked until the note moves into a chain.

When a note's only previous link points to an existing main note, the link may be right and the note's own ID stale: a renumbering moved its parent but not the note. Relinking would then attach the note to the wrong parent, so the mismatch also suggests renaming the note, and a fix MUST NOT rewrite such a link automatically.

### N8. Flat folder

The main notes folder is flat. A Markdown file in one of its subfolders, at any depth, is not a main note: it is a *note in a subfolder*, and that is its only issue. Lint applies no other rule to it, and it counts for none of them: its ID is not a duplicate of a main note's, and it is never a predecessor or a previous link target. This holds when the main notes folder is the vault root too, so every note in a folder of the vault is a note in a subfolder.

Folders, and files other than Markdown files, are never issues.

### Report order

Lint lists issues on notes without a valid ID (N1) first. Such a note is missing from the sequence, so it can cause orphans, skipped branches and previous link mismatches in the notes that follow it: `3A-Title` meant as `3a` makes `3b` and `3a1` orphans, and their links to it mismatches. Fixing the ID first often clears those knock-on issues. The other notes follow in sort order (R11), then notes in a subfolder (N8) by path.

## 6. Optional checks

These checks are personal preferences, not part of the Dotted Folgezettel ID rules. Each is off unless the user turns it on in **Settings → Compass → Optional lint checks**, and its rule ID starts with `O`. Like the note rules, they skip a note with a missing or malformed ID, and apply to standalone notes.

### O1. Title matches heading

The filename is the source of truth for the title. With this check on, a note's heading MUST be the title part of its filename (N1), or it is a *title mismatch*. The **Title heading** setting picks the mode:

- **Off** (default): the check doesn't run.
- **If present**: a note with no heading passes. A heading that is there MUST match.
- **Required**: a note with a title MUST have a matching heading.

Which heading counts:

- With **Only count # headings** on (default), the note's heading is its first heading, and only if that is a `#` heading. A note whose first heading is `##` or lower has no heading, even if a `#` heading follows.
- With it off, the first heading of any level counts.

Obsidian's inline title is not written to the file, so a note that relies on it has no heading.

- `3a-Some title` needs the heading `Some title`. A heading that differs is a mismatch, and so is no heading in **Required** mode.
- A heading that still includes the ID (`3a-Some title`) is a mismatch, unless the **Allow ID in heading** setting is on, which also accepts the whole filename as the heading.
- A note with no title (`3a`) MUST have no heading, or with that setting on, the heading `3a`, in either mode.

The heading is compared exactly, after trimming surrounding spaces.

## Origin

Written from the vault note `1e2b-Dot notation for multiple branches`. That note stays as the idea; this file is the specification.
