import { expect, test } from './support/fixtures';
import { folderMenu, renameFolder } from './support/file-explorer';

// Archive/ is a folder to move the main notes folder into.
test.use({
	launch: { vault: 'basic', settings: { mainNotesFolder: 'main' }, files: { 'Archive/Index.md': '# Archive\n' } },
});

test.describe('with a Sleeping folder', () => {
	test.use({
		launch: {
			vault: 'basic',
			settings: { mainNotesFolder: 'main', sleepingFolder: 'Archive/Sleeping' },
			files: { 'Archive/Sleeping/Idea.md': '# Idea\n' },
		},
	});

	test('Renaming a folder above the Sleeping folder keeps the setting pointing at it', async ({ obsidian }) => {
		const { page } = obsidian;
		await renameFolder(page, 'Archive', 'Library');
		await expect(page.locator('.nav-folder-title[data-path="Library"]')).toBeVisible();
		const settings = await obsidian.openSettings('Compass');
		await expect(settings.setting('Sleeping folder').locator('input')).toHaveValue('Library/Sleeping');
		await expect(settings.setting('Main notes folder').locator('input')).toHaveValue('main');
		await settings.screenshot('sleeping-folder-follows-rename');
		await settings.close();
	});
});

test('Renaming the main notes folder, or a folder above it, keeps the setting pointing at it', async ({
	obsidian,
}) => {
	const { page } = obsidian;
	const statusItem = page.locator('.compass-status-bar');
	await expect(statusItem).toHaveText('1 issue');

	// Rename the folder itself.
	await renameFolder(page, 'main', 'Zettels');
	await expect(page.locator('.nav-folder-title[data-path="Zettels"]')).toBeVisible();

	// Move it into Archive/, then rename Archive/, the folder above it.
	await folderMenu(page, 'Zettels', 'Move folder to');
	await page.locator('.prompt-input').fill('Archive');
	await expect(page.locator('.suggestion-item').first()).toContainText('Archive');
	await page.keyboard.press('Enter');
	await expect(page.locator('.nav-folder-title[data-path="Archive/Zettels"]')).toHaveCount(1);
	await renameFolder(page, 'Archive', 'Library');
	// Expand Library/ only if the rename left it collapsed: clicking an expanded folder collapses it.
	const collapsed = page.locator('.nav-folder.is-collapsed > .nav-folder-title[data-path="Library"]');
	if (await collapsed.count()) await collapsed.click();
	await expect(page.locator('.nav-folder-title[data-path="Library/Zettels"]')).toHaveCount(1);

	// Compass still finds the notes, re-lints them, and shows the folder's new path in Settings.
	await obsidian.runCommand('Compass: Show lint issues for all notes');
	await expect(page.locator('.compass-lint-panel')).toContainText('1 lint issue in 1 note');
	await expect(statusItem).toHaveText('1 issue');
	await obsidian.screenshot('1-linted-after-renames');
	const settings = await obsidian.openSettings('Compass');
	await expect(settings.setting('Main notes folder').locator('input')).toHaveValue('Library/Zettels');
	await settings.screenshot('2-setting-follows-renames');
	await settings.close();
});
