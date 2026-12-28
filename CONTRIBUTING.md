# Contributing

Report bugs and ideas in [GitHub Issues](https://github.com/theselftaughtdev42/compass/issues).

## Setup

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

`pnpm install` also turns on the Git hooks in `.githooks/`, unless you have set `core.hooksPath` or have hooks of your own in `.git/hooks`. Before each push they run `pnpm run lint`, which includes the SonarCloud rules that have failed a pull request before. `git push --no-verify` skips them.

## Architecture

The architecture is modelled with [LikeC4](https://likec4.dev) in [`docs/architecture/`](docs/architecture/). Run `pnpm run architecture:preview` to browse the diagrams (needs Node 22.23.3 or later).

## Packages

The repo is a pnpm workspace. The plugin is the root package. The Dotted Folgezettel standard is the `dotted-folgezettel` package in [`packages/core`](packages/core), with its spec, examples and glossary in [`packages/core/spec`](packages/core/spec). It has no Obsidian dependency and is private: the plugin depends on it through `workspace:*`, imports it only by its package name, and esbuild bundles it into `main.js`. ADR 0002 has the split. The root scripts below cover both packages; to run one of core's on its own, use `pnpm --filter dotted-folgezettel <script>`.

## Tests and CI

`pnpm test` runs the unit tests of both packages and `pnpm run lint` the linter. `pnpm run e2e` runs the end-to-end tests: it builds Compass, starts the real Obsidian app with Compass in a test vault, and drives it with Playwright. On macOS use `pnpm run e2e:docker`, which runs them headless in a Linux container as CI does. See [`tests/e2e/README.md`](tests/e2e/README.md).

`pnpm run mutation` runs mutation testing with [StrykerJS](https://stryker-mutator.io) (needs Node 22 or later): first over the plugin's Compass rules, lint logic, new-note content and utils, then over the standard in `packages/core`. Each prints a summary of the mutants the unit tests miss, and writes an HTML report to `reports/mutation/index.html` in its package (gitignored). A full run takes several minutes; to run it on one file, run the package's own script with `--mutate`:

```bash
pnpm run mutation:plugin --mutate src/utils/folder-path.ts
pnpm --filter dotted-folgezettel run mutation --mutate src/lint.ts
```

To keep a mutant that can't or shouldn't be killed, disable it inline with a reason, e.g. `// Stryker disable next-line EqualityOperator: <reason>`.

CI (`.github/workflows/ci.yml`) runs on pull requests and pushes to `main`: a `lint` job, a `test` job that builds and tests both packages on each Node version in the matrix, and an `e2e` job that uploads the tests' screenshots. Shared setup lives in `.github/actions/setup`.

## Releases

1. Run `pnpm version <patch|minor|major>`. It updates `package.json`, `manifest.json` and `versions.json`, commits, and tags without a leading `v` (`tagVersionPrefix` in `pnpm-workspace.yaml`).
2. Push with `git push --follow-tags`. `.github/workflows/release.yml` builds, attests `main.js` and `styles.css`, and creates a **draft** release with `main.js`, `manifest.json` and `styles.css`. The workflow needs **Settings → Actions → General → Workflow permissions** set to **Read and write**.
3. Publish the draft by hand.

Obsidian reads `manifest.json` on the default branch to find the latest version, then downloads the assets from the release whose tag matches that `version` exactly.
