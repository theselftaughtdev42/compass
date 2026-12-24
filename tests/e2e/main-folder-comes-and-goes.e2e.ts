import { mkdirSync, rmdirSync } from 'node:fs';
import path from 'node:path';
import { Page } from '@playwright/test';
import { expect, test } from './support/fixtures';
import type { Obsidian } from './support/fixtures';
import { ObsidianWindow } from './support/obsidian';

/** Deletes a folder that has notes in the file explorer, as a user would. */
async function deleteFolder(page: Page, folder: string): Promise<void> {
	// Containers have no system trash, so delete into the vault's .trash folder instead.
	await page.evaluate(() => (window as unknown as ObsidianWindow).app?.vault.setConfig('trashOption', 'local'));
	await page.locator(`.nav-folder-title[data-path="${folder}"]`).click({ button: 'right' });
	await page.locator('.menu-item', { hasText: 'Delete' }).click();
	await page.locator('.modal').getByRole('button', { name: 'Delete' }).click();
}

/** Checks the panel and status bar both say the main notes folder is missing. */
async function expectMissing({ page }: Obsidian, folder: string): Promise<void> {
	await expect(page.locator('.compass-lint-panel')).toContainText(`Main notes folder not found: "${folder}"`);
	await expect(page.locator('.compass-status-bar')).toHaveText('Folder missing');
}

/** Checks the panel and status bar both show a folder with no lint issues. */
async function expectClean({ page }: Obsidian): Promise<void> {
	await expect(page.locator('.compass-lint-panel')).toContainText('No lint issues');
	await expect(page.locator('.compass-status-bar')).toHaveText('No issues');
}

test.describe('main notes folder at the top of the vault', () => {
	// Spare/ is a folder to rename into the main notes folder.
	test.use({
		launch: { vault: 'basic', settings: { mainNotesFolder: 'main' }, files: { 'Spare/1.md': '# Spare\n' } },
	});

	test('Compass notices the main notes folder being deleted and coming back, even empty', async ({ obsidian }) => {
		const { page, vaultPath } = obsidian;
		const folder = path.join(vaultPath, 'main');
		await obsidian.runCommand('Compass: Toggle panel');
		await expect(page.locator('.compass-status-bar')).toHaveText('1 issue');

		await deleteFolder(page, 'main');
		await expectMissing(obsidian, 'main');
		await obsidian.screenshot('1-deleted');

		// Made and removed outside Obsidian, as a file manager or sync would: empty both times.
		mkdirSync(folder);
		await expectClean(obsidian);
		await obsidian.screenshot('2-back-empty');

		rmdirSync(folder);
		await expectMissing(obsidian, 'main');
		await obsidian.screenshot('3-empty-folder-deleted');

		await page.locator('.nav-folder-title[data-path="Spare"]').click({ button: 'right' });
		await page.locator('.menu-item', { hasText: 'Rename' }).click();
		const title = page.locator('.nav-folder-title[data-path="Spare"] .nav-folder-title-content');
		await expect(title).toHaveAttribute('contenteditable', 'true');
		await page.keyboard.press('ControlOrMeta+a');
		await page.keyboard.insertText('main');
		await page.keyboard.press('Enter');
		await expectClean(obsidian);
		await obsidian.screenshot('4-back-by-rename');
	});
});

test.describe('main notes folder inside another folder', () => {
	test.use({
		launch: { vault: 'basic', settings: { mainNotesFolder: 'Zettel/main' }, files: { 'Zettel/main/1.md': '# One\n' } },
	});

	test('Compass notices a folder above the main notes folder being deleted', async ({ obsidian }) => {
		const { page } = obsidian;
		await obsidian.runCommand('Compass: Toggle panel');
		await expectClean(obsidian);

		await deleteFolder(page, 'Zettel');
		await expectMissing(obsidian, 'Zettel/main');
		await obsidian.screenshot('folder-above-deleted');
	});
});
