# Compass

Compass is an Obsidian community plugin. Setup, tests, CI and releases are in `CONTRIBUTING.md`. For Obsidian's plugin API, guidelines and submission rules, use the `obsidian` skill.

## Proving a change

Prove a change or bug fix in real Obsidian: add or update a `*.e2e.ts` test that does the user's steps, run it with `pnpm run e2e:docker` on macOS (`pnpm run e2e` on Linux). For a bug, run it on `main` too to show it failing first. See `tests/e2e/README.md`.

## Architecture model

`docs/architecture/` holds a LikeC4 model of Compass: its components, how they depend on each other and on Obsidian, and the lint flows. When you change the model, also run `pnpm run architecture:validate` and `pnpm run architecture:format-check`.

Update the model in the same change when:

- a component is added, removed, renamed, split or merged, for example a new module that doesn't fold into an existing component, or a file that moves to another component;
- a dependency between components appears or goes away, for example a new import that crosses component lines;
- Compass starts or stops using part of Obsidian, which changes a Compass → Obsidian relationship;
- a drawn flow changes: what triggers a lint, the order of the steps, or what re-renders.

Changes that stay inside one component need no update, for example new lint rules, refactors or UI copy.

## Agent skills

### Issue tracker

Issues are tracked in GitHub Issues on `theselftaughtdev42/compass` (via `gh`). See `docs/agents/issue-tracker.md`.

### Triage labels

Default labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Two contexts: the Dotted Folgezettel standard (the `dotted-folgezettel` package in `packages/core`, glossary `packages/core/spec/GLOSSARY.md`) and the Compass plugin (root `GLOSSARY.md`), listed in `GLOSSARY-MAP.md`. ADRs are in `docs/adr/`. See `docs/agents/domain.md`.
