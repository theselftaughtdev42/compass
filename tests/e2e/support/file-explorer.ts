import { Page } from '@playwright/test';
import { expect } from './fixtures';

/** Right-clicks a folder in the file explorer and selects a menu item. */
export async function folderMenu(page: Page, folder: string, item: string): Promise<void> {
	await page.locator(`.nav-folder-title[data-path="${folder}"]`).click({ button: 'right' });
	await page.locator('.menu-item', { hasText: item }).click();
}

/** Renames a folder in the file explorer, as a user would. */
export async function renameFolder(page: Page, folder: string, name: string): Promise<void> {
	await folderMenu(page, folder, 'Rename');
	const title = page.locator(`.nav-folder-title[data-path="${folder}"] .nav-folder-title-content`);
	await expect(title).toHaveAttribute('contenteditable', 'true');
	await page.keyboard.press('ControlOrMeta+a');
	await page.keyboard.insertText(name);
	await page.keyboard.press('Enter');
}

/**
 * Waits until the file explorer shows the folder `name` in `folder`. After a move or rename Obsidian may leave
 * `folder` collapsed, which hides what is in it, so expands it whenever it is.
 */
export async function expectSubfolder(page: Page, folder: string, name: string): Promise<void> {
	const collapsed = page.locator(`.nav-folder.is-collapsed > .nav-folder-title[data-path="${folder}"]`);
	await expect(async () => {
		if (await collapsed.count()) await collapsed.click({ timeout: 1000 });
		await expect(page.locator(`.nav-folder-title[data-path="${folder}/${name}"]`)).toHaveCount(1, { timeout: 1000 });
	}).toPass({ timeout: 15_000 });
}

/** Expands every folder, so each note can be right-clicked. */
export async function expandFolders(page: Page): Promise<void> {
	const collapsed = page.locator('.nav-folder.is-collapsed > .nav-folder-title');
	while (await collapsed.count()) await collapsed.first().click();
}

/** Right-clicks a note whose folder is expanded, and waits for its menu. */
export async function rightClickNote(page: Page, note: string): Promise<void> {
	await page.locator(`.nav-file-title[data-path="${note}"]`).click({ button: 'right' });
	await expect(page.locator('.menu')).toBeVisible();
}

/** Obsidian sometimes drops an Escape sent the moment a menu opens: press it until the menu closes. */
export async function closeMenu(page: Page): Promise<void> {
	await expect(async () => {
		await page.keyboard.press('Escape');
		await expect(page.locator('.menu')).toBeHidden({ timeout: 1000 });
	}).toPass();
}
