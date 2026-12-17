# Compass

Compass keeps a Dotted Folgezettel Zettelkasten in Obsidian in order. Every main note has a place in a sequence, set by its ID (like `3a.1b`, where each dot marks one more branch off the same parent), and Compass checks that the sequence follows fixed rules.

Dotted Folgezettel is a flavour of classic Folgezettel. Classic IDs alternate numbers and letters (`3a1b`): adding a segment starts a branch (`3a` → `3a1`) and incrementing it continues that branch (`3a2`). A second, separate line of thought off `3a` has nowhere of its own to go. Dotted Folgezettel adds dots to give it one (`3a.1`), so each branch keeps its own sequence.

## Features

- **Compass panel**: select the compass icon in the ribbon, or run **Compass: Toggle panel**, to see lint issues for the open note (**This note**) or for every main note (**All notes**).
- **Lint checks**: missing, malformed and duplicate IDs; orphans and skipped branches; missing or mismatched previous links; and, optionally, headings that don't match the note's title.
- **Lint automatically**: on by default, Compass re-lints when a main note or setting changes. Turn it off to lint only with **Compass: Lint note** or **Compass: Lint all notes**.

## Install

Copy `main.js`, `manifest.json` and `styles.css` to `<Vault>/.obsidian/plugins/compass/`, reload Obsidian, then turn on Compass in **Settings → Community plugins**. Set your main notes folder in **Settings → Compass**: Compass reads only that folder and lints nothing until it is set. Enter `/` to use the whole vault.

## Development

```bash
pnpm install
pnpm run dev
```

To try a build in a vault elsewhere on your machine, set `COMPASS_VAULT` to the vault's path, in your shell or in a `.env` file at the repo root (gitignored; copy `.env.example` to start):

```bash
COMPASS_VAULT=/path/to/vault
```

Each build then copies `main.js`, `manifest.json` and `styles.css` to `<vault>/.obsidian/plugins/compass/`. Separate several vaults with `:` (`;` on Windows). A path without a `.obsidian` folder is skipped. Install the [Hot Reload](https://github.com/pjeby/hot-reload) plugin in the vault to reload Compass after each build.

### Architecture

The architecture is modelled with [LikeC4](https://likec4.dev) in [`docs/architecture/`](docs/architecture/). Run `pnpm run architecture:preview` to browse the diagrams (needs Node 22.23.3 or later).
