/** Steps and checks that several tests share. */
import type { Page } from '@playwright/test';
import { expect } from './fixtures';
import type { Obsidian } from './fixtures';
import type { ObsidianWindow } from './obsidian';

/** The path of the note that is open and active. */
export const activePath = (page: Page) =>
	page.evaluate(() => (window as unknown as ObsidianWindow).app?.workspace.getActiveFile()?.path);

/** Opens a note and waits until it has focus, or it can steal the palette's Enter. */
export async function openAndFocus(obsidian: Obsidian, note: string): Promise<void> {
	await obsidian.openNote(note);
	await expect.poll(() => activePath(obsidian.page)).toBe(note);
}

/** Clicks **Find similar notes** in Settings, turning it on or off. */
export async function toggleSimilarNotes(obsidian: Obsidian): Promise<void> {
	const settings = await obsidian.openSettings('Compass');
	await settings.setting('Find similar notes').locator('.checkbox-container').click();
	await settings.close();
}
