# Similar notes by embeddings from Voyage, called directly and indexed in the vault

To find the notes similar to a given note, Compass compares meaning using embeddings. An online service, Voyage (`voyage-4-large`), turns each main note's title and body into an embedding. The plugin calls it directly from the user's device with the user's own key; there is no Compass server. All comparing happens on the device, against every main note in turn.

This is Compass's first use of the network, its first secret and its first saved data beyond settings, so the feature is off until the user turns it on.

- **Key**: held in Obsidian's secret storage, never in `data.json` or the index.
- **Index**: JSON files in a visible folder at the top of the vault, so it syncs with the notes. Each file is filled to about 1 MB, then the next is started under a unique name. An entry holds the embedding, the model and a fingerprint of the text, so a note is only processed again when its text changes, and a lost entry is simply made again.

## Considered options

- **Asking a chat model which notes are similar**: rejected. It costs more and is slower on every request, and stops working once the collection is too big to send.
- **A Compass server between the plugin and the service**: rejected. It means hosting costs and handling other people's notes.
- **Google (`gemini-embedding-001`) or OpenAI (`text-embedding-3-large`)**: rejected for now. Voyage scored highest on public retrieval benchmarks and is free to start. Google has better evidence for comparing note to note and doesn't train on paid use, but needs billing on. OpenAI doesn't train on API text by default, but scored clearly lower.
- **A choice of services**: rejected. Similarity scores don't carry over between models, so each would need its own cutoffs.
- **An index kept per device, outside the vault**: rejected. Every device would process every note again.
- **A hidden folder or a Markdown file for the index**: rejected. Obsidian Sync skips hidden folders, and would merge a Markdown file in ways that could corrupt it.
- **A fixed number of index files**: rejected in favour of files that grow, so a small vault has one file and there is no number to outgrow.

## Consequences

- Voyage trains on what it is sent unless the user opts out, which needs a payment card on file. Settings must say so beside the key.
- Obsidian Sync only syncs the index with **Sync all other types** on. Without it, each device builds its own.
- Changing model means processing every note again and setting the similarity cutoffs again from a trial on real notes.
- The Compass panel gains a tab that isn't about lint. As with lint (ADR 0001), the panel holds no results itself.
- Processing waits for a clean lint, which it learns from the lint store.
