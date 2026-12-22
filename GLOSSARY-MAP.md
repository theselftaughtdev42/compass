# Glossary map

Compass has two contexts, each with its own glossary. Read each one relevant to the topic.

- **Dotted Folgezettel** ([`packages/core/spec/GLOSSARY.md`](packages/core/spec/GLOSSARY.md)): the standard's terms, such as main note, Dotted Folgezettel ID, segment, chain, predecessor, and the standard's lint issues (orphan, skipped branch, duplicate ID, …). They say nothing about Obsidian. Spec: [`packages/core/spec/dotted-folgezettel-ids.md`](packages/core/spec/dotted-folgezettel-ids.md). Code: the `dotted-folgezettel` package in [`packages/core`](packages/core).
- **Compass** ([`GLOSSARY.md`](GLOSSARY.md)): the plugin's terms, such as lint run, lint store, stale, previous link, missing previous link and previous link mismatch. They build on the standard's. Spec: [`docs/spec/compass-rules.md`](docs/spec/compass-rules.md).

A term is defined in one glossary only. ADRs for both contexts are in [`docs/adr/`](docs/adr/).
