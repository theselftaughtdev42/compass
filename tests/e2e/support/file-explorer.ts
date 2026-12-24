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
