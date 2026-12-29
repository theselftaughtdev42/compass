# End-to-end tests in real Obsidian

These tests start the real Obsidian desktop app, install this repo's build of Compass into a throwaway copy of a test vault, and drive Obsidian the way a user does: the command palette, typing in notes, reading the Compass panel. Each test can save screenshots as evidence.

Use them to prove that a change works, or that a bug is fixed, in Obsidian itself rather than only in unit tests.

## Run

```bash
pnpm run e2e:docker                   # in a Linux container, as CI does (needs Docker): use this on macOS
pnpm run e2e                          # on this machine: Linux, or OBSIDIAN_PATH set
pnpm run e2e -g "previous link"       # one test, by name (works with e2e:docker too)
```

- Screenshots go to `e2e-results/screenshots/`, and the HTML report to `e2e-results/report/` (`pnpm exec playwright show-report e2e-results/report`).
- On Linux the first run downloads the Obsidian AppImage from GitHub into `.obsidian-cache/<version>-<arch>/` (about 140 MB), checks it against the SHA-256 pinned in `support/install-obsidian.ts`, and reuses it after that. Both folders are gitignored.
- With no `DISPLAY`, the harness starts its own virtual display with `Xvfb`, so it runs headless in containers and CI. Install it with `apt-get install xvfb` if it is missing. Unpacking the AppImage needs `libz.so` (`apt-get install zlib1g-dev`), which GitHub's Ubuntu runners already have.
- `OBSIDIAN_VERSION=1.x.y` tests against another Obsidian release; pin its SHA-256 in `support/install-obsidian.ts`, or pass it in `OBSIDIAN_SHA256`. `OBSIDIAN_PATH=/path/to/obsidian` uses an Obsidian you already have, which is how `pnpm run e2e` runs on macOS and Windows; it opens a real window on your screen.

## How it works

1. `support/obsidian.ts` copies the vault from `vaults/<name>/` to a temp folder, copies `main.js`, `manifest.json` and `styles.css` into `.obsidian/plugins/compass/`, writes the plugin's `data.json` from the test's settings, and registers the vault as open in a private Obsidian config folder.
2. It launches Obsidian with `--remote-debugging-port`, connects Playwright over the Chrome DevTools Protocol, selects **Trust author and enable plugins** in the first-open prompt, and waits until Compass has loaded.
3. Each test gets a fresh Obsidian and a fresh vault, and everything is deleted afterwards.
4. Up to four tests run side by side, each Obsidian on a virtual display of its own. With a real screen (`DISPLAY` set, macOS or Windows) they run one at a time, as they would take each other's focus. `--workers=1` does the same anywhere.

## Write a test

Add a `*.e2e.ts` file in `tests/e2e/`:

```ts
import { expect, test } from './support/fixtures';

// Pick a vault from tests/e2e/vaults/ and the plugin settings to start with.
test.use({ launch: { vault: 'basic', settings: { mainNotesFolder: 'main' } } });

test('what the user does and sees', async ({ obsidian }) => {
	const { page } = obsidian;
	await obsidian.openNote('main/1b.md');
	await obsidian.runCommand('Compass: Show lint issues for all notes');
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
- `openSettings(tab)`: opens **Settings** on a tab, such as `'Compass'`, and returns its window: `setting(name)` finds one setting's row, and `close()` closes Settings and gives the vault window focus back. Obsidian 1.15 opens Settings in a window of its own, so assert on its `page`, not the vault window's.
- `reload()`: reloads the vault window and waits for Compass to load again, as restarting Obsidian would.
- `passTime(seconds)`: moves the vault window's clock forward, for a test of something Compass does after a long delay. It needs `launch.controlClock`.
- `emulateMobile()`: switches Obsidian to its mobile layout (`app.emulateMobile`), which reloads the vault window, and waits for Compass to load again. Mobile has no status bar, and the ribbon is in the left sidebar.

`launch.files` writes more files into the vault copy, by vault path, for content too big or repetitive to commit, such as hundreds of generated notes. `launch.secrets` puts secrets in Obsidian's secret storage, by name, before Compass loads: `{ secrets: { voyage: 'pa-test' }, settings: { similarNotes: true, voyageKeySecret: 'voyage' } }` starts with Similar notes on and a key set. The container has no keyring, so Obsidian stores them unencrypted there, and a notice says so when the window reloads; use made-up keys only. `launch.beforePlugins(page)` runs in the vault window before Compass loads, for example to start recording what its status bar shows from the first lint on.

The `voyage` fixture is a fake Voyage server on this machine. Every test's Obsidian is launched with options that point Voyage's address at it (`support/fake-voyage.ts`, which needs `openssl` in `/usr/bin`, or its path in `OPENSSL_PATH`), so no test reaches the real one. Ask for it beside `obsidian` to read its `requests` and `texts()`, answer with another `status`, `refuse` texts that hold some words, or `hold()` and `release()` its answers. A note whose text says `similarity 0.7` comes out exactly that similar to one that says `similarity 1`.

Add a vault for a new scenario as a folder under `vaults/`. Don't commit a `.obsidian/` folder in it unless the test needs one: the harness writes what Obsidian needs.

## Proving a bug fix

Write a test that does the bug's steps and asserts the correct behaviour. Run it on `main` to see it fail (with a `failure` screenshot), then on the fix's branch to see it pass.

## Tips

- Don't sit out a delay of more than a few seconds: set `launch.controlClock` and call `passTime`. The timers and `Date` in the vault window move together, while files, requests and Obsidian itself stay real, so before asserting that something did *not* happen, still wait a moment in real time for it to arrive.
- Tests run side by side, so don't share files, ports or anything else outside the test's own vault.
- Use `page.keyboard.insertText` to type Markdown into a note: `keyboard.type` triggers the editor's auto-pairing of brackets and quotes.
- Containers have no system trash, so deleting a note fails there. Set `app.vault.setConfig('trashOption', 'local')` first to delete into the vault's `.trash` folder.
- Press shortcuts with `ControlOrMeta` and a lowercase key (`ControlOrMeta+p`): it is Cmd on macOS and Ctrl elsewhere, and Obsidian ignores `Control+P`.
