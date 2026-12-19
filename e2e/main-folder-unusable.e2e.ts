import { readdirSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from './support/fixtures';
import type { Obsidian } from './support/fixtures';

const COMMANDS = ['New next note', 'New branch', 'New chain', 'Lint note', 'Lint all notes'];

/** Runs each command that needs the main notes folder, checking it only shows `message` and does nothing else. */
async function expectEachCommandOnlyNotices(obsidian: Obsidian, message: string, shot: string): Promise<void> {
	const { page } = obsidian;
	const notes = () => readdirSync(path.join(obsidian.vaultPath, 'main')).sort();
	const before = notes();
	await obsidian.openNote('main/1.md');
	for (const command of COMMANDS) {
		await obsidian.runCommand(`Compass: ${command}`);
		const notice = page.locator('.notice', { hasText: message });
		await expect(notice).toBeVisible();
		if (command === 'New chain') await obsidian.screenshot(shot);
		await expect(page.locator('.compass-new-note')).toBeHidden();
		await expect(page.locator('.compass-lint-panel')).toBeHidden();
		await notice.click();
		await expect(notice).toBeHidden();
	}
	expect(notes()).toEqual(before);
}

test.describe('with no main notes folder set', () => {
	test.use({ launch: { vault: 'basic', settings: { mainNotesFolder: '' } } });

	test('Compass commands say to set the main notes folder and do nothing else', async ({ obsidian }) => {
		await expectEachCommandOnlyNotices(obsidian, 'Set the main notes folder in Compass settings first', 'no-folder-notice');
	});
});

test.describe('with a main notes folder that does not exist', () => {
	test.use({ launch: { vault: 'basic', settings: { mainNotesFolder: 'Gone' } } });

	test('Compass commands name the missing folder and do nothing else', async ({ obsidian }) => {
		await expectEachCommandOnlyNotices(obsidian, 'Main notes folder not found: "Gone"', 'missing-folder-notice');
	});
});
