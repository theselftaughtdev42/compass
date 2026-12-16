import { expect, test } from './support/fixtures';

// Hundreds of notes that each link to the note before them: a fresh vault has no metadata cache, so
// Obsidian is still indexing them when its layout is ready and Compass starts its first lint.
const PAIRS = 300;
const files: Record<string, string> = {};
for (let root = 2; root < PAIRS + 2; root++) {
	files[`main/${root}.md`] = `# Root ${root}\n`;
	files[`main/${root}a.md`] = `---\nprevious: "[[${root}]]"\n---\n# Branch ${root}a\n`;
}
type RecordingWindow = Window & { compassStatusTexts?: string[] };

test.use({
	launch: {
		vault: 'basic',
		settings: { mainNotesFolder: 'main' },
		files,
		// Before Compass loads, start recording every count its status bar shows, to catch a first lint
		// that read notes before they were indexed and reported their previous links missing.
		beforePlugins: async (page) => {
			await page.evaluate(() => {
				const seen: string[] = [];
				(window as RecordingWindow).compassStatusTexts = seen;
				new MutationObserver(() => {
					const item = document.querySelector('.compass-status-bar');
					const text = item?.textContent ?? '';
					if (item && !item.classList.contains('compass-hidden') && text && text !== seen.at(-1)) seen.push(text);
				}).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
			});
		},
	},
});

test('With Lint automatically on, Compass lints by itself at startup, after indexing every note', async ({
	obsidian,
}) => {
	const { page } = obsidian;
	const statusItem = page.locator('.compass-status-bar');

	// No command run: only main/1b.md has an issue.
	await expect(statusItem).toHaveText('1 issue');
	await obsidian.runCommand('Compass: Toggle panel');
	const panel = page.locator('.compass-lint-panel');
	await expect(panel).toContainText('1 lint issue in 1 note');
	await expect(panel).toContainText('Missing previous link should link to 1a');
	await obsidian.screenshot('linted-at-startup');

	// Undefined if the window reloaded and lost the recorder: fail rather than pass on nothing.
	const seen = await page.evaluate(() => (window as RecordingWindow).compassStatusTexts);
	expect(seen).toEqual(['1 issue']);
});
