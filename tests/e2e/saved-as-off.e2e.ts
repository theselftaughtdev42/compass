import { expect, test } from './support/fixtures';

// Settings saved by a version that had **Lint automatically**, turned off.
test.use({ launch: { vault: 'basic', settings: { mainNotesFolder: 'main', autoLint: false } } });

test('With Lint automatically saved as off, Compass still lints by itself and has no setting for it', async ({
	obsidian,
}) => {
	const { page } = obsidian;
	const panel = page.locator('.compass-lint-panel');
	const statusItem = page.locator('.compass-status-bar');
	// No command run.
	await expect(statusItem).toHaveText('1 issue');
	await obsidian.runCommand('Compass: Toggle panel');
	await expect(panel).toContainText('1 lint issue in 1 note');
	await expect(page.getByRole('button', { name: 'Re-run lint' })).toHaveCount(0);
	await expect(panel).not.toContainText('Last run');
	await obsidian.screenshot('1-linted-at-startup');

	await obsidian.openNote('main/1b.md');
	await page.locator('.cm-content').click();
	await page.keyboard.press('ControlOrMeta+Home');
	await page.keyboard.insertText('---\nprevious: "[[1a]]"\n---\n');
	await expect(panel).toContainText('No lint issues');
	await expect(statusItem).toHaveText('No issues');
	await obsidian.screenshot('2-updated-after-edit');

	const settings = await obsidian.openSettings('Compass');
	await expect(settings.setting('Show in status bar')).toBeVisible();
	await expect(settings.setting('Lint automatically')).toHaveCount(0);
	await settings.screenshot('3-no-setting');
	await settings.close();
});
