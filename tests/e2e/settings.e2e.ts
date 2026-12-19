import { expect, test } from './support/fixtures';

// No main notes folder yet: the user sets one in Settings → Compass and turns options on and off.
test.use({ launch: { vault: 'basic', settings: {} } });

test('Settings → Compass changes what the panel and status bar show', async ({ obsidian }) => {
	const { page } = obsidian;
	const panel = page.locator('.compass-lint-panel');
	const statusItem = page.locator('.compass-status-bar');
	await obsidian.runCommand('Compass: Toggle panel');
	await expect(panel).toContainText('Set your main notes folder in Settings → Compass to start linting.');
	await expect(statusItem).toHaveText('Set folder');

	const settings = await obsidian.openSettings('Compass');
	await settings.setting('Main notes folder').locator('input').fill('main');
	await expect(panel).toContainText('1 lint issue in 1 note');
	await expect(statusItem).toHaveText('1 issue');
	await settings.screenshot('1-folder-set');
	await obsidian.screenshot('1-folder-set-linted');

	// The title heading check flags the three notes whose heading isn't their (empty) title.
	await expect(settings.setting('Only count # headings')).toBeHidden();
	await settings.setting('Title heading').locator('select.dropdown:not(.is-measuring)').selectOption('If present');
	await expect(settings.setting('Only count # headings')).toBeVisible();
	await expect(settings.setting('Allow ID in heading')).toBeVisible();
	await expect(panel).toContainText('4 lint issues in 3 notes');
	await expect(panel).toContainText('Title mismatch');
	await expect(statusItem).toHaveText('4 issues');
	await settings.screenshot('2-title-heading-on');
	await obsidian.screenshot('2-title-heading-linted');

	await settings.setting('Show in status bar').locator('.checkbox-container').click();
	await expect(statusItem).toBeHidden();

	// With Lint automatically off, Show in status bar goes away, and the panel offers a re-run.
	await settings.setting('Lint automatically').locator('.checkbox-container').click();
	await expect(settings.setting('Show in status bar')).toBeHidden();
	await expect(page.locator('.compass-lint-rerun')).toBeVisible();
	await settings.screenshot('3-lint-automatically-off');

	// Changing a setting now marks the results stale instead of linting.
	await settings.setting('Title heading').locator('select.dropdown:not(.is-measuring)').selectOption('Off');
	await expect(panel).toContainText('Results may be out of date');
	await expect(panel).toContainText('4 lint issues in 3 notes');
	await settings.close();
	await obsidian.screenshot('3-stale-after-setting-change');
});
