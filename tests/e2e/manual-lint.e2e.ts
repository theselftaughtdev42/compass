import { expect, test } from './support/fixtures';

test.use({ launch: { vault: 'basic', settings: { mainNotesFolder: 'main', autoLint: false } } });

test('With Lint automatically off, Compass lints only when asked and flags stale results', async ({ obsidian }) => {
	const { page } = obsidian;
	const panel = page.locator('.compass-lint-panel');
	const rerun = page.getByRole('button', { name: 'Re-run lint' });
	// The status bar shows a count only while Compass lints automatically.
	await expect(page.locator('.compass-status-bar')).toBeHidden();

	await obsidian.runCommand('Compass: Toggle panel');
	await expect(panel).toContainText('Not run yet');
	await obsidian.screenshot('1-not-run-yet');
	await panel.getByRole('button', { name: 'Run lint' }).click();
	await expect(panel).toContainText('1 lint issue in 1 note');

	// Fix the issue: the panel keeps the old results and says they may be out of date.
	await obsidian.openNote('main/1b.md');
	await page.locator('.cm-content').click();
	await page.keyboard.press('ControlOrMeta+Home');
	await page.keyboard.insertText('---\nprevious: "[[1a]]"\n---\n');
	await expect(panel).toContainText('Results may be out of date');
	await expect(panel).toContainText('1 lint issue in 1 note');
	await expect(rerun).toHaveClass(/\bis-stale\b/);
	await obsidian.screenshot('2-stale');

	await rerun.click();
	await expect(panel).toContainText('No lint issues');
	await expect(panel).not.toContainText('Results may be out of date');
	await expect(rerun).not.toHaveClass(/\bis-stale\b/);
	await expect(page.locator('.compass-status-bar')).toBeHidden();
	await obsidian.screenshot('3-re-run');
});
