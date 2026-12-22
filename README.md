# Compass

Compass keeps a Dotted Folgezettel Zettelkasten in Obsidian in order. Every main note has a place in a sequence, set by its ID (like `3a.1b`, where each dot marks one more branch off the same parent), and Compass checks that the sequence follows fixed rules.

Dotted Folgezettel is a flavour of classic Folgezettel. Classic IDs alternate numbers and letters (`3a1b`): adding a segment starts a branch (`3a` → `3a1`) and incrementing it continues that branch (`3a2`). A second, separate line of thought off `3a` has nowhere of its own to go. Dotted Folgezettel adds dots to give it one (`3a.1`), so each branch keeps its own sequence.

## Features

- **Compass panel**: select the compass icon in the ribbon, or run **Compass: Toggle panel**, to see lint issues for the open note (**This note**) or for every main note (**All notes**).
- **Lint checks**: missing, malformed and duplicate IDs; orphans and skipped branches; missing or mismatched previous links; and, optionally, headings that don't match the note's title.
- **New notes**: right-click a main note in the file explorer, or run the command on the open note, for **New next note** (on a last note: `3a` → `3b`), **New branch** (once the next note exists: `3a` → `3a1`, or the next free `3a.1`) and **New chain** (the next unused root: `5a`). Compass picks the ID, asks for a title and adds the previous link.
- **Lint automatically**: on by default, Compass re-lints when a main note or setting changes. Turn it off to lint only with **Compass: Lint note** or **Compass: Lint all notes**.

## Install

Copy `main.js`, `manifest.json` and `styles.css` to `<Vault>/.obsidian/plugins/compass/`, reload Obsidian, then turn on Compass in **Settings → Community plugins**. Set your main notes folder in **Settings → Compass**: Compass reads only that folder and lints nothing until it is set. Enter `/` to use the whole vault. The folder is flat: notes in its subfolders aren't linted, and each one gets a *Note in a subfolder* issue saying so.

## Development

```bash
pnpm install
pnpm dlx skills@1.10.1 install --frozen-lockfile   # agent skills from skills-lock.json, into .agents/skills/ (gitignored)
pnpm run dev
```

To try a build in a vault elsewhere on your machine, set `COMPASS_VAULT` to the vault's path, in your shell or in a `.env` file at the repo root (gitignored; copy `.env.example` to start):

```bash
COMPASS_VAULT=/path/to/vault
```

Each build then copies `main.js`, `manifest.json` and `styles.css` to `<vault>/.obsidian/plugins/compass/`. Separate several vaults with `:` (`;` on Windows). A path without a `.obsidian` folder is skipped. Install the [Hot Reload](https://github.com/pjeby/hot-reload) plugin in the vault to reload Compass after each build.

### Architecture

The architecture is modelled with [LikeC4](https://likec4.dev) in [`docs/architecture/`](docs/architecture/). Run `pnpm run architecture:preview` to browse the diagrams (needs Node 22.23.3 or later).

### Tests and CI

`pnpm test` runs the unit tests and `pnpm run lint` the linter. `pnpm run e2e` runs the end-to-end tests: it builds Compass, starts the real Obsidian app with Compass in a test vault, and drives it with Playwright. On macOS use `pnpm run e2e:docker`, which runs them headless in a Linux container as CI does. See [`tests/e2e/README.md`](tests/e2e/README.md).

`pnpm run mutation` runs mutation testing with [StrykerJS](https://stryker-mutator.io) (needs Node 22 or later) over the rules, the lint logic, the new-note plan and the utils. It prints a summary of the mutants the unit tests miss, and writes an HTML report to `reports/mutation/index.html` (gitignored). A full run takes several minutes; to run it on one file, pass `--mutate`:

```bash
pnpm run mutation --mutate src/utils/folder-path.ts
```

To keep a mutant that can't or shouldn't be killed, disable it inline with a reason, e.g. `// Stryker disable next-line EqualityOperator: <reason>`.

CI (`.github/workflows/ci.yml`) runs on pull requests and pushes to `main`: a `lint` job, a `test` job that builds and tests on each Node version in the matrix, and an `e2e` job that uploads the tests' screenshots. Shared setup lives in `.github/actions/setup`.

### Releases

1. Run `pnpm version <patch|minor|major>`. It updates `package.json`, `manifest.json` and `versions.json`, commits, and tags without a leading `v` (`tagVersionPrefix` in `pnpm-workspace.yaml`).
2. Push with `git push --follow-tags`. `.github/workflows/release.yml` builds, attests `main.js` and `styles.css`, and creates a **draft** release with `main.js`, `manifest.json` and `styles.css`. The workflow needs **Settings → Actions → General → Workflow permissions** set to **Read and write**.
3. Publish the draft by hand.

Obsidian reads `manifest.json` on the default branch to find the latest version, then downloads the assets from the release whose tag matches that `version` exactly.
