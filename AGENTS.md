# Obsidian community plugin

## Project overview

- Target: Obsidian Community Plugin (TypeScript → bundled JavaScript).
- Entry point: `src/main.ts` compiled to `main.js` and loaded by Obsidian.
- Required release artifacts: `main.js`, `manifest.json`, and optional `styles.css`.

## Architecture model

`docs/architecture/` holds a LikeC4 model of Compass: its components, how they depend on each other and on Obsidian, and the lint flows. Preview it with `pnpm run architecture:preview`. When you change the model, also run `pnpm run architecture:validate` and `pnpm run architecture:format-check`.

Update the model in the same change when:

- a component is added, removed, renamed, split or merged, for example a new module that doesn't fold into an existing component, or a file that moves to another component;
- a dependency between components appears or goes away, for example a new import that crosses component lines;
- Compass starts or stops using part of Obsidian, which changes a Compass → Obsidian relationship;
- a drawn flow changes: what triggers a lint, the order of the steps, or what re-renders.

Changes that stay inside one component need no update, for example new lint rules, refactors or UI copy.

## Environment & tooling

- Node.js: use current LTS (Node 18+ recommended).
- **Package manager: pnpm**, pinned by `packageManager` in `package.json`. Repo-level pnpm settings live in `pnpm-workspace.yaml`.
- **Bundler: esbuild** (required for this sample - `esbuild.config.mjs` and build scripts depend on it). Alternative bundlers like Rollup or webpack are acceptable for other projects if they bundle all external dependencies into `main.js`.
- Types: `obsidian` type definitions.

### Install

```bash
pnpm install
pnpm dlx skills@1.10.1 install --frozen-lockfile
```

The second command restores the agent skills listed in `skills-lock.json` into `.agents/skills/` (gitignored).

### Dev (watch)

```bash
pnpm run dev
```

### Production build

```bash
pnpm run build
```

## Linting

- ESLint is preconfigured with `eslint-plugin-obsidianmd` for Obsidian-specific rules.
- Run `pnpm run lint` to lint the project.
- CI (`.github/workflows/ci.yml`) runs on pull requests and pushes to `main`: a `lint` job, a `test` job that builds and tests on each Node version in the matrix, and an `e2e` job that runs the tests in real Obsidian and uploads their screenshots. Add new checks as jobs there; shared setup lives in `.github/actions/setup`.

## File & folder conventions

- **Organize code into multiple files**: Split functionality across separate modules rather than putting everything in `main.ts`.
- Source lives in `src/`. Keep `main.ts` small and focused on plugin lifecycle (loading, unloading, registering commands).
- **Example file structure**:
    ```
    src/
      main.ts           # Plugin entry point, lifecycle management
      settings.ts       # Settings interface and defaults
      commands/         # Command implementations
        command1.ts
        command2.ts
      ui/              # UI components, modals, views
        modal.ts
        view.ts
      utils/           # Utility functions, helpers
        helpers.ts
        constants.ts
      types.ts         # TypeScript interfaces and types
    ```
- **Do not commit build artifacts**: Never commit `node_modules/`, `main.js`, or other generated files to version control.
- Keep the plugin small. Avoid large dependencies. Prefer browser-compatible packages.
- Generated output should be placed at the plugin root or `dist/` depending on your build setup. Release artifacts must end up at the top level of the plugin folder in the vault (`main.js`, `manifest.json`, `styles.css`).

## Manifest rules (`manifest.json`)

- Must include (non-exhaustive):
    - `id` (plugin ID; for local dev it should match the folder name)
    - `name`
    - `version` (Semantic Versioning `x.y.z`)
    - `minAppVersion`
    - `description`
    - `isDesktopOnly` (boolean)
    - Optional: `author`, `authorUrl`, `fundingUrl` (string or map)
- Never change `id` after release. Treat it as stable API.
- Keep `minAppVersion` accurate when using newer APIs.
- `id` must be unique across published plugins and must not contain `obsidian`.
- `description`: at most 250 characters, ends with a period, no emoji, starts with an action (not "This is a plugin…").
- Omit `fundingUrl` unless you accept donations.
- Canonical requirements: [Submission requirements for plugins](https://docs.obsidian.md/Community+directory/Submission+requirements+for+plugins).

## Testing

- Manual install for testing: copy `main.js`, `manifest.json`, `styles.css` (if any) to:
    ```
    <Vault>/.obsidian/plugins/<plugin-id>/
    ```
- Reload Obsidian and enable the plugin in **Settings → Community plugins**.

### End-to-end tests in real Obsidian

`pnpm run e2e` builds the plugin, starts the real Obsidian desktop app (headless under Xvfb on Linux) with Compass installed in a test vault, and drives it with Playwright like a user. See `e2e/README.md`.

- To prove a change or bug fix works, add or update a `*.e2e.ts` test that does the user's steps, run it, and attach the screenshots from `e2e-results/screenshots/` to the pull request. For a bug, run it on `main` too to show it failing first.
- On macOS, run `pnpm run e2e:docker`: it runs the tests in a Linux container, headless, as CI does.
- The first run on Linux downloads Obsidian from GitHub into `.obsidian-cache/`.

## Commands & settings

- Any user-facing commands should be added via `this.addCommand(...)`.
- If the plugin has configuration, provide a settings tab and sensible defaults.
- Persist settings using `this.loadData()` / `this.saveData()`.
- Use stable command IDs; avoid renaming once released.

## Versioning & releases

- Bump the version with `pnpm version <patch|minor|major>`: it updates `package.json`, `manifest.json` and `versions.json` (plugin version → minimum app version), commits, and tags without a leading `v` (`tagVersionPrefix` in `pnpm-workspace.yaml`).
- Push the tag (`git push --follow-tags`). `.github/workflows/release.yml` builds, attests `main.js` and `styles.css`, and creates a **draft** release with `main.js`, `manifest.json` and `styles.css` as assets; publish the draft by hand. The workflow needs **Settings → Actions → General → Workflow permissions** set to **Read and write**.
- The release tag must exactly match `manifest.json`'s `version`. Do not use a leading `v`.
- Obsidian reads `manifest.json` on the default branch to find the latest version, then downloads the assets from the release with that tag.

### Community directory

- Submit through the [Community directory](https://community.obsidian.md), not a PR to `obsidianmd/obsidian-releases`: sign in with an Obsidian account, link GitHub, then **Add your plugin**. See [Submit your plugin](https://docs.obsidian.md/Plugins/Releasing/Submit+your+plugin).
- The directory reads `manifest.json` at HEAD of the default branch, and needs `README.md`, `LICENSE` and `manifest.json` in the repo root.
- Review is automated; fix what it reports by publishing a new release with a higher version. The plugin isn't installable from Obsidian until those errors are resolved.

## Security, privacy, and compliance

Follow Obsidian's **Developer Policies** and **Plugin Guidelines**. In particular:

- Default to local/offline operation. Only make network requests when essential to the feature.
- No hidden telemetry. If you collect optional analytics or call third-party services, require explicit opt-in and document clearly in `README.md` and in settings.
- Never execute remote code, fetch and eval scripts, or auto-update plugin code outside of normal releases.
- Minimize scope: read/write only what's necessary inside the vault. Do not access files outside the vault.
- Clearly disclose any external services used, data sent, and risks.
- Respect user privacy. Do not collect vault contents, filenames, or personal information unless absolutely necessary and explicitly consented.
- Avoid deceptive patterns, ads, or spammy notifications.
- Register and clean up all DOM, app, and interval listeners using the provided `register*` helpers so the plugin unloads safely.

## UX & copy guidelines (for UI text, commands, settings)

- Prefer sentence case for headings, buttons, and titles.
- Use clear, action-oriented imperatives in step-by-step copy.
- Use **bold** to indicate literal UI labels. Prefer "select" for interactions.
- Use arrow notation for navigation: **Settings → Community plugins**.
- Keep in-app strings short, consistent, and free of jargon.

## Performance

- Keep startup light. Defer heavy work until needed.
- Avoid long-running tasks during `onload`; use lazy initialization.
- Batch disk access and avoid excessive vault scans.
- Debounce/throttle expensive operations in response to file system events.

## Coding conventions

- TypeScript with `"strict": true` preferred.
- **Keep `main.ts` minimal**: Focus only on plugin lifecycle (onload, onunload, addCommand calls). Delegate all feature logic to separate modules.
- **Split large files**: If any file exceeds ~200-300 lines, consider breaking it into smaller, focused modules.
- **Use clear module boundaries**: Each file should have a single, well-defined responsibility.
- Bundle everything into `main.js` (no unbundled runtime deps).
- Avoid Node/Electron APIs if you want mobile compatibility; set `isDesktopOnly` accordingly.
- Prefer `async/await` over promise chains; handle errors gracefully.

## Mobile

- Where feasible, test on iOS and Android.
- Don't assume desktop-only behavior unless `isDesktopOnly` is `true`.
- Avoid large in-memory structures; be mindful of memory and storage constraints.

## Agent do/don't

**Do**

- Add commands with stable IDs (don't rename once released).
- Provide defaults and validation in settings.
- Write idempotent code paths so reload/unload doesn't leak listeners or intervals.
- Use `this.register*` helpers for everything that needs cleanup.

**Don't**

- Introduce network calls without an obvious user-facing reason and documentation.
- Ship features that require cloud services without clear disclosure and explicit opt-in.
- Store or transmit vault contents unless essential and consented.

## Common tasks

### Organize code across multiple files

**main.ts** (minimal, lifecycle only):

```ts
import { Plugin } from 'obsidian';
import { MySettings, DEFAULT_SETTINGS } from './settings';
import { registerCommands } from './commands';

export default class MyPlugin extends Plugin {
	settings!: MySettings;

	async onload() {
		this.settings = Object.assign(
			{},
			DEFAULT_SETTINGS,
			(await this.loadData()) as Partial<MySettings>,
		);
		registerCommands(this);
	}
}
```

**settings.ts**:

```ts
export interface MySettings {
	enabled: boolean;
	apiKey: string;
}

export const DEFAULT_SETTINGS: MySettings = {
	enabled: true,
	apiKey: '',
};
```

**commands/index.ts**:

```ts
import { Plugin } from 'obsidian';
import { doSomething } from './my-command';

export function registerCommands(plugin: Plugin) {
	plugin.addCommand({
		id: 'do-something',
		name: 'Do something',
		callback: () => doSomething(plugin),
	});
}
```

### Add a command

```ts
this.addCommand({
	id: 'your-command-id',
	name: 'Do the thing',
	callback: () => this.doTheThing(),
});
```

### Persist settings

```ts
interface MySettings { enabled: boolean }
const DEFAULT_SETTINGS: MySettings = { enabled: true };

async onload() {
  this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData() as Partial<MySettings>);
  await this.saveData(this.settings);
}
```

### Register listeners safely

```ts
this.registerEvent(
	this.app.workspace.on('file-open', (f) => {
		/* ... */
	}),
);
this.registerDomEvent(activeWindow, 'resize', () => {
	/* ... */
});
this.registerInterval(
	window.setInterval(() => {
		/* ... */
	}, 1000),
);
```

## Troubleshooting

- Plugin doesn't load after build: ensure `main.js` and `manifest.json` are at the top level of the plugin folder under `<Vault>/.obsidian/plugins/<plugin-id>/`.
- Build issues: if `main.js` is missing, run `pnpm run build` or `pnpm run dev` to compile your TypeScript source code.
- Commands not appearing: verify `addCommand` runs after `onload` and IDs are unique.
- Settings not persisting: ensure `loadData`/`saveData` are awaited and you re-render the UI after changes.
- Mobile-only issues: confirm you're not using desktop-only APIs; check `isDesktopOnly` and adjust.

## References

- Obsidian sample plugin: https://github.com/obsidianmd/obsidian-sample-plugin
- API documentation: https://docs.obsidian.md
- Developer policies: https://docs.obsidian.md/Community+directory/Developer+policies
- Submission requirements: https://docs.obsidian.md/Community+directory/Submission+requirements+for+plugins
- Plugin guidelines: https://docs.obsidian.md/Plugins/Releasing/Plugin+guidelines
- Style guide: https://help.obsidian.md/style-guide

## Agent skills

### Issue tracker

Issues are tracked in GitHub Issues on `theselftaughtdev42/compass` (via `gh`). See `docs/agents/issue-tracker.md`.

### Triage labels

Default labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` + `docs/adr/` at the repo root. See `docs/agents/domain.md`.
