import { expect, test } from './support/fixtures';

// main/1b.md has no previous link: Compass should flag it, and stop once the user adds one.
test.use({ launch: { vault: 'basic', settings: { mainNotesFolder: 'main' } } });

test('Compass flags a missing previous link, and adding the link clears it', async ({ obsidian }) => {
	const { page } = obsidian;
	const panel = page.locator('.compass-lint-panel');
	const statusBar = page.locator('.status-bar');
	await obsidian.openNote('main/1b.md');

	await obsidian.runCommand('Compass: Show lint issues for all notes');

	await expect(panel).toContainText('1 lint issue in 1 note');
	await expect(panel).toContainText('Missing previous link should link to 1a');
	await expect(statusBar).toContainText('1 issue');
	await obsidian.screenshot('1-issue-reported');

	// Type the missing property at the top of the note, as a user would.
	await page.locator('.cm-content').click();
	await page.keyboard.press('ControlOrMeta+Home');
	await page.keyboard.insertText('---\nprevious: "[[1a]]"\n---\n');

	// The panel and status bar update by themselves.
	await expect(panel).toContainText('No lint issues');
	await expect(statusBar).toContainText('No issues');
	await obsidian.screenshot('2-issue-fixed');
});

test('The lint commands open the panel on This note or All notes', async ({ obsidian }) => {
	const { page } = obsidian;
	const panel = page.locator('.compass-lint-panel');
	const tab = (name: string) => page.getByRole('tab', { name });
	await obsidian.openNote('main/1b.md');

	await obsidian.runCommand('Compass: Show lint issues for this note');
	await expect(tab('This note')).toHaveAttribute('aria-selected', 'true');
	await expect(panel.locator('.compass-lint-scope')).toHaveText('1b');
	await expect(panel).toContainText('Missing previous link should link to 1a');
	await obsidian.screenshot('1-this-note');

	await obsidian.runCommand('Compass: Show lint issues for all notes');
	await expect(tab('All notes')).toHaveAttribute('aria-selected', 'true');
	await expect(panel).toContainText('1 lint issue in 1 note');
	await expect(page.locator('.notice')).toHaveCount(0);
	await obsidian.screenshot('2-all-notes');
});
