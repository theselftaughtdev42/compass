# No catch-all chain

Chain 0 was a catch-all for main notes with no wider context yet (#29). Its notes, called standalone notes, were exempt from the sequence and previous link rules. That made it look like a chain without being one: an ID says where a note belongs, and these notes had IDs that said nothing. We remove the catch-all and standalone notes from the Dotted Folgezettel standard and from Compass.

Root 0 stays valid, but chain 0 is now a chain like any other, with every rule applying to it. Zero is a number like any other too, so the first new chain in an empty main notes folder is chain 0.

A note with no justified place among the main notes yet is not a main note. In Compass it is a sleeping note: it has no ID, is never linted, and is kept in a Sleeping folder until it is established. Sleeping is Compass's idea, not the standard's, so the standard only covers notes that have a place.

## Considered options

- **Keep chain 0 as the catch-all**: rejected. Every sequence rule needs an exception for it, and the IDs it gives out mislead.
- **Forbid root 0**: rejected. Without the catch-all there is nothing special about it, so there is no reason to forbid it.
- **Define sleeping notes in the standard**: rejected. The standard is about IDs and the notes that carry them, and a sleeping note has none.

## Consequences

- Chain 0 notes that linted clean before can now have issues, such as an orphan or a missing previous link. Compass offers no migration: the user links each into chain 0, or drops its ID and moves it to the Sleeping folder.
- Similar notes (ADR 0003) covers sleeping notes as well as main notes.
