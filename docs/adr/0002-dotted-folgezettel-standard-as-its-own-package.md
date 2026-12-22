# The Dotted Folgezettel standard as its own package

The Dotted Folgezettel standard moves out of the plugin into a workspace package, `packages/core` (named `dotted-folgezettel`), so other tools can later use the same rules as Compass. Examples are a CLI, a CI check over a vault, or a plugin for another editor. Core holds the standard and the rules and calculations that follow from it, with no dependency on Obsidian. The plugin depends on it through `workspace:*` and extends it with rules of its own that exist only because of Obsidian. Core stays `private: true` at `0.0.0` until a real consumer needs it published. esbuild inlines it into `main.js`, so plugin releases don't change.

## The split

The spec (`docs/spec/dotted-folgezettel-ids.md` and `examples.json`) moves into core as its source of truth, organised in three layers:

- **R rules** (R1–R11): pure ID notation, covering syntax, segment values, sequence and sort order.
- **N rules**: how notes in a folder of Markdown files carry IDs. Today's N1–N4 keep their numbers, and N8 (flat folder) becomes N5.
- **O rules**: optional but recommended for readability. O1 (title matches heading) stays optional and off by default in the plugin.

The previous link rules (today's N5–N7) leave the standard. They exist so Obsidian's graph shows sequences, so they become the plugin's **Compass rules**, C1–C3, with their own spec doc and examples in the plugin. The spec's "Report order" section is about presentation, so it moves there too.

Code follows the spec:

- **Core**: `src/rules/*` (ID parsing and sequence calculations, `lintNotes` for N and O rules, title-heading, rule IDs and summaries, the issue kinds' glossary names); the ID planning in `create/new-note-plan.ts` and `newNoteBasename`; the `# heading` part of `newNoteContent`; and the N8 path checks in `utils/folder-path.ts`. Core returns structured lint issues.
- **Plugin**: everything that imports `obsidian`; the `previous` front matter that `newNoteContent` writes; the C-rule checks; `renamedFolderPath` and the folder setting sentinels; `lint/report.ts` (issue sentences, grouping and report order); the lint store and panel and status bar state.

The plugin extends core with a plain union, `LintIssue = CoreLintIssue | CompassLintIssue`. It runs its C rules after core's `lintNotes` using core's exported ID helpers. Core has no plugin or registry mechanism.

`GLOSSARY.md` splits too. The standard's terms (ID, segment, chain, predecessor, orphan, …) move to a glossary next to core's spec, the plugin's terms (lint store, stale, previous link, …) stay at the root, and a `GLOSSARY-MAP.md` points to both. That makes this a two-context repo, as `docs/agents/domain.md` describes.

## Layout

The plugin stays the root workspace package, and `packages/core` sits beside it. The Obsidian app reads `manifest.json`, `README.md` and, when needed, `versions.json` from the root of the default branch. It installs `main.js`, `manifest.json` and `styles.css` from release assets. A directory entry is only `owner/repo` with no path, and a symlinked root manifest is served as link text. See `docs/research/obsidian-plugin-monorepo-layout.md`. With the plugin at the root, `release.yml`, `version-bump.mjs`, e2e and BRAT are unchanged.

## Considered options

- **Don't extract; enforce the boundary with a lint rule instead**: rejected. There are future consumers in mind, and a separate package with no `obsidian` dependency enforces the boundary by construction.
- **Keep the previous link rules in the standard, abstracted** ("a note may record its predecessor; if it does, it must match"): rejected. It would write a rule into the standard that exists only because of Obsidian.
- **Keep N5–N7's numbers in the plugin**: rejected. The prefix should say which layer owns a rule, and we're pre-1.0, so renumbering is cheap now.
- **Plugin source in `packages/plugin/`, with a single `manifest.json` and `versions.json` at the root**: deferred. It touches about 8 files (release asset paths, e2e paths, a root `build` that hands off to the plugin) and has two untested unknowns, and the root still has to hold plugin files. Revisit if the root gets crowded.
- **A root `manifest.json` copied from or symlinked to the package**: rejected. A copy can drift, and a symlink doesn't work over raw.githubusercontent.com.
- **Publish core now**: deferred until a real consumer. The package name scope, the registry and versioning between the two packages get decided then.

## Consequences

- User-visible rule IDs change: N8 → N5, and N5–N7 → C1–C3.
- Core gets its own vitest and Stryker config and keeps the `examples.json`-driven tests. The C rules get their own examples, run by the plugin's tests.
- The architecture model gains a separate **Dotted Folgezettel** system that Compass depends on.
- How the work is split into PRs gets decided when this is turned into a spec.
