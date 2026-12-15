# End-to-end tests in real Obsidian

These tests start the real Obsidian desktop app, install this repo's build of Compass into a throwaway copy of a test vault, and drive Obsidian the way a user does: the command palette, typing in notes, reading the Compass panel. Each test can save screenshots as evidence.

Use them to prove that a change works, or that a bug is fixed, in Obsidian itself rather than only in unit tests.

## Run

```bash
pnpm run e2e                          # build, then run every e2e test
pnpm exec playwright test -c e2e -g "previous link"   # one test, by name (build first)
```

- Screenshots go to `e2e-results/screenshots/`, and the HTML report to `e2e-results/report/` (`pnpm exec playwright show-report e2e-results/report`).
- On Linux the first run downloads the Obsidian AppImage from GitHub into `.obsidian-cache/<version>/` (about 140 MB) and reuses it after that. Both folders are gitignored.
- With no `DISPLAY`, the harness starts its own virtual display with `Xvfb`, so it runs headless in containers and CI. Install it with `apt-get install xvfb` if it is missing.
- `OBSIDIAN_VERSION=1.x.y` tests against another Obsidian release. `OBSIDIAN_PATH=/path/to/obsidian` uses an Obsidian you already have, which is the only option on macOS and Windows.

## How it works

1. `support/obsidian.ts` copies the vault from `vaults/<name>/` to a temp folder, copies `main.js`, `manifest.json` and `styles.css` into `.obsidian/plugins/compass/`, writes the plugin's `data.json` from the test's settings, and registers the vault as open in a private Obsidian config folder.
2. It launches Obsidian with `--remote-debugging-port`, connects Playwright over the Chrome DevTools Protocol, selects **Trust author and enable plugins** in the first-open prompt, and waits until Compass has loaded.
3. Each test gets a fresh Obsidian and a fresh vault, and everything is deleted afterwards.

## Write a test

Add a `*.e2e.ts` file in `e2e/`:

```ts
import { expect, test } from './support/fixtures';

// Pick a vault from e2e/vaults/ and the plugin settings to start with.
test.use({ vault: { vault: 'basic', settings: { mainNotesFolder: 'main' } } });

test('what the user does and sees', async ({ obsidian }) => {
	const { page } = obsidian;
	await obsidian.openNote('main/1b.md');
	await obsidian.runCommand('Compass: Lint all notes');
	await expect(page.locator('.compass-lint-panel')).toContainText('Missing previous link');
	await obsidian.screenshot('after-lint');
});
```

The `obsidian` fixture gives you:

- `page`: the Playwright page for the vault window. Click, type and assert on it as on any web page. `window.app` in it is Obsidian's `App`, for setup that a user can't do quickly.
- `runCommand(name)`: opens the command palette, types the name and runs it.
- `openNote(path)`: opens a note by its vault path.
- `screenshot(name)`: saves a PNG to `e2e-results/screenshots/` and attaches it to the report. A failing test saves a `failure` screenshot by itself.
- `vaultPath`: the vault copy on disk, to read what a test wrote.

Add a vault for a new scenario as a folder under `vaults/`. Don't commit a `.obsidian/` folder in it unless the test needs one: the harness writes what Obsidian needs.

## Proving a bug fix

Write a test that does the bug's steps and asserts the correct behaviour. Run it on `main` to see it fail (with a `failure` screenshot), then on the fix's branch to see it pass, and post both screenshots on the pull request.

## Tips

- Use `page.keyboard.insertText` to type Markdown into a note: `keyboard.type` triggers the editor's auto-pairing of brackets and quotes.
- Press shortcuts with a lowercase key (`Control+p`): Obsidian ignores `Control+P`.
