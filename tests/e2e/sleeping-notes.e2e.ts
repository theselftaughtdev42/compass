import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures';
import type { Obsidian } from './support/fixtures';
import { ObsidianWindow } from './support/obsidian';

const IDEA = '---\ntags:\n  - later\n---\n# An idea\n\nNot settled, see [[1a]].\n';

const activePath = (page: Page) =>
	page.evaluate(() => (window as unknown as ObsidianWindow).app?.workspace.getActiveFile()?.path);

/** Opens a note and waits until it has focus, or it can steal the palette's Enter. */
async function open(obsidian: Obsidian, note: string): Promise<void> {
	await obsidian.openNote(note);
	await expect.poll(() => activePath(obsidian.page)).toBe(note);
}

/** Runs Put to sleep on the open note, checking it only says `message` and the note stays where it was. */
async function expectRefused(obsidian: Obsidian, note: string, message: string): Promise<void> {
	const { page } = obsidian;
	await open(obsidian, note);
	await obsidian.runCommand('Compass: Put to sleep');
	const notice = page.locator('.notice', { hasText: message });
	await expect(notice).toBeVisible();
	await obsidian.screenshot(`refused-${path.basename(note, '.md')}`);
	await notice.click();
	await expect(notice).toBeHidden();
	expect(await activePath(page)).toBe(note);
	expect(existsSync(path.join(obsidian.vaultPath, note))).toBe(true);
}

/** Expands every folder in the file explorer, so each note can be right-clicked. */
async function expandFolders(page: Page): Promise<void> {
	const collapsed = page.locator('.nav-folder.is-collapsed > .nav-folder-title');
	while (await collapsed.count()) await collapsed.first().click();
}

async function rightClick(page: Page, note: string): Promise<void> {
	await page.locator(`.nav-file-title[data-path="${note}"]`).click({ button: 'right' });
	await expect(page.locator('.menu')).toBeVisible();
}

/** Obsidian sometimes drops an Escape sent the moment a menu opens: press it until the menu closes. */
async function closeMenu(page: Page): Promise<void> {
	await expect(async () => {
		await page.keyboard.press('Escape');
		await expect(page.locator('.menu')).toBeHidden({ timeout: 1000 });
	}).toPass();
}

const putToSleepItem = (page: Page) => page.locator('.menu .menu-item', { hasText: 'Put to sleep' });

test.describe('with the Sleeping folder inside the main notes folder', () => {
	test.use({
		launch: {
			vault: 'basic',
			settings: { mainNotesFolder: 'main' },
			files: {
				'main/Inbox/Idea.md': IDEA,
				'main/Inbox/Second.md': '# Second\n',
				'main/Sleeping/Old.md': '# Old\n',
				'Links.md': 'See [[main/Inbox/Idea]].\n',
			},
		},
	});

	test('Notes are put to sleep by command and right-click, keep their links, and are not linted', async ({ obsidian }) => {
		const { page } = obsidian;
		const panel = page.locator('.compass-lint-panel');
		const read = (file: string) => readFileSync(path.join(obsidian.vaultPath, file), 'utf8');
		await page.evaluate(() => {
			(window as unknown as ObsidianWindow).app?.vault.setConfig('alwaysUpdateLinks', true);
		});
		await obsidian.runCommand('Compass: Show lint issues for all notes');
		// 1b's missing previous link, and three notes in subfolders.
		await expect(panel).toContainText('4 lint issues in 4 notes');

		// Setting the Sleeping folder takes the note in it out of the results.
		const settings = await obsidian.openSettings('Compass');
		const sleeping = settings.setting('Sleeping folder').locator('input');
		await sleeping.fill('main');
		await expect(settings.page.getByText('This is the main notes folder.')).toBeVisible();
		await settings.screenshot('1-main-notes-folder-refused');
		await sleeping.fill('main/Sleeping');
		await expect(settings.page.getByText('This is the main notes folder.')).toBeHidden();
		await expect(panel).toContainText('3 lint issues in 3 notes');
		const main = settings.setting('Main notes folder').locator('input');
		await main.fill('main/Sleeping');
		await expect(settings.page.getByText('This is the Sleeping folder.')).toBeVisible();
		await settings.screenshot('2-sleeping-folder-refused');
		await main.fill('main');
		await settings.close();
		await expect(panel).toContainText('3 lint issues in 3 notes');

		await open(obsidian, 'main/Inbox/Idea.md');
		await obsidian.runCommand('Compass: Put to sleep');
		await expect.poll(() => activePath(page)).toBe('main/Sleeping/Idea.md');
		await expect(panel).toContainText('2 lint issues in 2 notes');
		expect(read('main/Sleeping/Idea.md')).toBe(IDEA);
		expect(existsSync(path.join(obsidian.vaultPath, 'main/Inbox/Idea.md'))).toBe(false);
		await expect.poll(() => read('Links.md')).not.toContain('Inbox');
		await obsidian.screenshot('3-asleep-by-command');

		// The link still opens the note.
		await open(obsidian, 'Links.md');
		await page.locator('.workspace-leaf.mod-active .cm-hmd-internal-link').click({ modifiers: ['ControlOrMeta'] });
		await expect.poll(() => activePath(page)).toBe('main/Sleeping/Idea.md');

		// The panel says a sleeping note isn't a main note, not that it needs a lint.
		await page.getByRole('tab', { name: 'This note' }).click();
		await expect(panel).toContainText('"Idea" isn\'t a main note');
		await page.getByRole('tab', { name: 'All notes' }).click();

		await expandFolders(page);
		await rightClick(page, 'main/Inbox/Second.md');
		await expect(putToSleepItem(page)).toBeVisible();
		await obsidian.screenshot('4-put-to-sleep-in-menu');
		await putToSleepItem(page).click();
		await expect(page.locator('.nav-file-title[data-path="main/Sleeping/Second.md"]')).toBeVisible();
		await expect(panel).toContainText('1 lint issue in 1 note');
		await obsidian.screenshot('5-asleep-by-right-click');

		// Main notes and sleeping notes have no item.
		for (const note of ['main/1a.md', 'main/Sleeping/Idea.md']) {
			await rightClick(page, note);
			await expect(putToSleepItem(page)).toHaveCount(0);
			await closeMenu(page);
		}
	});
});

test.describe('with a note of the same name in the Sleeping folder', () => {
	test.use({
		launch: {
			vault: 'basic',
			settings: { mainNotesFolder: 'main', sleepingFolder: 'Sleeping' },
			files: { 'Idea.md': IDEA, 'Sleeping/Idea.md': '# Another idea\n', 'main/No ID.md': '# No ID\n' },
		},
	});

	test('Put to sleep refuses a main note, a sleeping note and a taken name', async ({ obsidian }) => {
		await expectRefused(obsidian, 'main/1a.md', '"1a" is a main note, so it can\'t be put to sleep');
		await expectRefused(obsidian, 'main/No ID.md', '"No ID" is a main note, so it can\'t be put to sleep');
		await expectRefused(obsidian, 'Sleeping/Idea.md', '"Idea" is already asleep');
		await expectRefused(obsidian, 'Idea.md', 'The Sleeping folder already has a note named "Idea"');
		expect(readFileSync(path.join(obsidian.vaultPath, 'Sleeping/Idea.md'), 'utf8')).toBe('# Another idea\n');
	});
});

test.describe('when Obsidian fails to update links', () => {
	test.use({
		launch: {
			vault: 'basic',
			settings: { mainNotesFolder: 'main', sleepingFolder: 'Sleeping' },
			files: { 'Idea.md': IDEA, 'Links.md': 'See [[Idea]].\n', 'Sleeping/Old.md': '# Old\n' },
		},
	});

	test('Put to sleep says the note moved', async ({ obsidian }) => {
		const { page } = obsidian;
		await page.evaluate(() => {
			const { app } = window as unknown as ObsidianWindow;
			if (app) app.fileManager.updateAllLinks = () => Promise.reject(new Error('disk full'));
		});
		await open(obsidian, 'Idea.md');
		await obsidian.runCommand('Compass: Put to sleep');
		await expect(
			page.locator('.notice', { hasText: 'The note is asleep, but links to it may not be updated: disk full' }),
		).toBeVisible();
		await obsidian.screenshot('asleep-links-not-updated');
		expect(existsSync(path.join(obsidian.vaultPath, 'Sleeping/Idea.md'))).toBe(true);
		expect(existsSync(path.join(obsidian.vaultPath, 'Idea.md'))).toBe(false);
	});
});

for (const [state, sleepingFolder, message] of [
	['unset', '', 'Set the Sleeping folder in Compass settings first'],
	['missing', 'Gone', 'Sleeping folder not found: "Gone"'],
	['the main notes folder', 'main', "The Sleeping folder can't be the main notes folder"],
] as const) {
	test.describe(`with the Sleeping folder ${state}`, () => {
		test.use({ launch: { vault: 'basic', settings: { mainNotesFolder: 'main', sleepingFolder } } });

		test('Put to sleep says what to fix, has no menu item, and main notes are still linted', async ({ obsidian }) => {
			const { page } = obsidian;
			await expect(page.locator('.compass-status-bar')).toHaveText('1 issue');
			await expectRefused(obsidian, 'Welcome.md', message);
			await rightClick(page, 'Welcome.md');
			await expect(putToSleepItem(page)).toHaveCount(0);
		});
	});
}
