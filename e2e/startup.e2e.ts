import { expect, test } from './support/fixtures';

// Hundreds of notes that each link to the note before them: a fresh vault has no metadata cache, so
// Obsidian is still indexing them when its layout is ready and Compass starts its first lint.
const PAIRS = 300;
const files: Record<string, string> = {};
for (let root = 2; root < PAIRS + 2; root++) {
	files[`main/${root}.md`] = `# Root ${root}\n`;
	files[`main/${root}a.md`] = `---\nprevious: "[[${root}]]"\n---\n# Branch ${root}a\n`;
}
test.use({ launch: { vault: 'basic', settings: { mainNotesFolder: 'main' }, files } });

test('With Lint automatically on, Compass lints by itself at startup, after indexing every note', async ({
	obsidian,
}) => {
	const { page } = obsidian;
	const statusItem = page.locator('.compass-status-bar');

	// Record every count the status bar shows from now on, to catch a first lint that read notes
	// before they were indexed and reported their previous links missing.
	await page.evaluate(() => {
		const seen: string[] = [];
		(window as unknown as { compassStatusTexts: string[] }).compassStatusTexts = seen;
		const item = document.querySelector('.compass-status-bar');
		if (!item) return;
		const record = () => {
			if (!item.classList.contains('compass-hidden')) seen.push(item.textContent ?? '');
		};
		record();
		new MutationObserver(record).observe(item, { subtree: true, childList: true, characterData: true, attributes: true });
	});

	// No command run: only main/1b.md has an issue.
	await expect(statusItem).toHaveText('1 issue');
	await obsidian.runCommand('Compass: Toggle panel');
	const panel = page.locator('.compass-lint-panel');
	await expect(panel).toContainText('1 lint issue in 1 note');
	await expect(panel).toContainText('Missing previous link should link to 1a');
	await obsidian.screenshot('linted-at-startup');

	const seen = await page.evaluate(() => (window as unknown as { compassStatusTexts: string[] }).compassStatusTexts);
	expect(new Set(seen)).toEqual(new Set(['1 issue']));
});
