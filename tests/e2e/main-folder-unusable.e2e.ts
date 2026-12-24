import { readdirSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from './support/fixtures';
import type { Obsidian } from './support/fixtures';

const COMMANDS = ['New next note', 'New branch', 'New chain'];

/** Checks each lint command opens the panel on its tab, which says what's wrong, with no notice. */
async function expectLintCommandsExplain(obsidian: Obsidian, explanation: string, shot: string): Promise<void> {
	const { page } = obsidian;
	for (const [command, tab] of [
		['Show lint issues for this note', 'This note'],
		['Show lint issues for all notes', 'All notes'],
	] as const) {
		await obsidian.runCommand(`Compass: ${command}`);
		await expect(page.getByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true');
		await expect(page.locator('.compass-lint-panel')).toContainText(explanation);
		await expect(page.locator('.notice')).toHaveCount(0);
	}
	await obsidian.screenshot(shot);
}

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

	test('Commands that create notes say to set the folder; lint commands open the panel', async ({ obsidian }) => {
		await expectEachCommandOnlyNotices(obsidian, 'Set the main notes folder in Compass settings first', 'no-folder-notice');
		await expectLintCommandsExplain(obsidian, 'Set your main notes folder in Settings → Compass', 'no-folder-panel');
	});
});

test.describe('with a main notes folder that does not exist', () => {
	test.use({ launch: { vault: 'basic', settings: { mainNotesFolder: 'Gone' } } });

	test('Commands that create notes name the missing folder; lint commands open the panel', async ({ obsidian }) => {
		await expectEachCommandOnlyNotices(obsidian, 'Main notes folder not found: "Gone"', 'missing-folder-notice');
		await expectLintCommandsExplain(obsidian, 'Main notes folder not found: "Gone"', 'missing-folder-panel');
	});
});
