# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase.

## Before exploring, read these

This repo has two contexts. **`GLOSSARY-MAP.md`** at the repo root lists them:

- **Dotted Folgezettel**: the standard. Its glossary, **`docs/spec/GLOSSARY.md`**, sits next to its spec (`docs/spec/dotted-folgezettel-ids.md`) and defines the standard's terms (main note, Dotted Folgezettel ID, segment, chain, predecessor, orphan, …) in language that says nothing about Obsidian.
- **Compass**: the plugin. The root **`GLOSSARY.md`** defines only Compass's own terms (lint run, lint store, stale, previous link, …) and refers to the standard's glossary for the rest. Its rules are in `docs/spec/compass-rules.md`.

Read each glossary relevant to the topic: usually both, since Compass's terms build on the standard's. Also read the ADRs in **`docs/adr/`** that touch the area you're about to work in; they cover both contexts.

## File structure

```
/
├── GLOSSARY-MAP.md        ← lists both contexts
├── GLOSSARY.md            ← Compass's terms
├── docs/
│   ├── adr/               ← decisions for both contexts
│   └── spec/
│       ├── GLOSSARY.md    ← the standard's terms
│       ├── dotted-folgezettel-ids.md
│       └── compass-rules.md
└── src/
```

A term is defined in one glossary only. A term of the standard (it would hold for any tool applying it) goes in `docs/spec/GLOSSARY.md`; a term that exists only because of Compass or Obsidian goes in the root `GLOSSARY.md`. When the standard moves into its own package (ADR 0002), its spec and glossary move together.

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in the glossary of its context. Don't drift to synonyms the glossary explicitly avoids.

If the concept you need isn't in the glossary yet, that's a signal: either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `/domain-modeling`).

## Flag ADR conflicts

If your output contradicts an existing ADR, surface it explicitly rather than silently overriding:

> _Contradicts ADR-0007 (event-sourced orders), but worth reopening because…_
