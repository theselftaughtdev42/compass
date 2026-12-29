import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures';
import type { Obsidian } from './support/fixtures';
import type { ObsidianWindow } from './support/obsidian';

const SETTINGS = { mainNotesFolder: 'main', sleepingFolder: 'Sleeping', similarNotes: true, voyageKeySecret: 'voyage' };
const LAUNCH = { vault: 'basic', settings: SETTINGS, secrets: { voyage: 'pa-E2eMadeUpVoyageKey' } };
const IDEA = '---\ntags:\n  - later\nprevious: "[[Welcome]]"\n---\nIntro.\n\n# Rough\n\nMy idea, similarity 1. See [[1a]].\n';
const FILES = {
	'main/1.md': '# Not a title\n',
	'main/1b.md': '---\nprevious: "[[1a]]"\n---\nThe last note, similarity 0.9.\n',
	'main/1a.md': '---\nprevious: "[[1]]"\n---\nIts next note exists, similarity 0.7.\n',
	'Inbox/Idea.md': IDEA,
	'Links.md': 'See [[Idea]] and [[Inbox/Idea|this]].\n',
};

const panel = (page: Page) => page.locator('.compass-lint-panel');
const modal = (page: Page) => page.locator('.modal').filter({ has: page.locator('.compass-new-note') });
const title = (page: Page) => modal(page).getByLabel('Title');
const error = (page: Page) => modal(page).locator('.compass-new-note-error');
const pick = (page: Page, place: string) => panel(page).getByRole('button', { name: place }).click();
const confirm = (page: Page) => modal(page).getByRole('button', { name: 'Establish' }).click();
const read = (obsidian: Obsidian, file: string) => readFileSync(path.join(obsidian.vaultPath, file), 'utf8');
const exists = (obsidian: Obsidian, file: string) => existsSync(path.join(obsidian.vaultPath, file));
const activePath = (page: Page) =>
	page.evaluate(() => (window as unknown as ObsidianWindow).app?.workspace.getActiveFile()?.path);

/** Has Obsidian update links without asking, as **Automatically update internal links** does. */
const alwaysUpdateLinks = (page: Page) =>
	page.evaluate(() => (window as unknown as ObsidianWindow).app?.vault.setConfig('alwaysUpdateLinks', true));

async function ask(obsidian: Obsidian, note = 'Inbox/Idea.md'): Promise<void> {
	await obsidian.openNote(note);
	await expect.poll(() => activePath(obsidian.page)).toBe(note);
	await obsidian.runCommand('Compass: Find similar notes');
	await expect(panel(obsidian.page).getByRole('button', { name: 'New chain' })).toBeVisible();
}

/** Checks that the open note, established as `name`, is in the latest lint, and that no main note has an issue. */
async function expectClean(obsidian: Obsidian, name: string): Promise<void> {
	// The note moves a moment before the modal closes, and the command palette can't open over it.
	await expect(modal(obsidian.page)).toHaveCount(0);
	await obsidian.runCommand('Compass: Show lint issues for this note');
	await expect(panel(obsidian.page)).toHaveText(`${name}No lint issues`);
	await expect(obsidian.page.locator('.compass-status-bar')).toHaveText('No issues');
}

test.describe('with the title heading check on', () => {
	const RULED = '---\nA quick thought\n---\nMore, similarity 1.\n';
	test.use({
		launch: {
			...LAUNCH,
			settings: { ...SETTINGS, titleHeading: 'required' },
			files: { ...FILES, 'main/1.md': '', 'Inbox/Plain.md': '## Part\n\nSimilarity 1.\n', 'Inbox/Ruled.md': RULED, 'Inbox/Bare.md': 'No heading, similarity 1.\n' },
		},
	});

	test('a next note gets its ID, previous link, heading and folder, and links follow it; cancelling changes nothing', async ({
		obsidian,
	}) => {
		const { page } = obsidian;
		await alwaysUpdateLinks(page);
		await ask(obsidian);
		await obsidian.screenshot('1-places');
		await pick(page, 'Next note: 1c');
		await expect(modal(page)).toContainText('ID: 1c');
		await expect(title(page)).toHaveValue('Idea');
		await title(page).fill('Changed my mind');
		await page.keyboard.press('Escape');
		await expect(modal(page)).toHaveCount(0);
		expect(read(obsidian, 'Inbox/Idea.md')).toBe(IDEA);

		await pick(page, 'Next note: 1c');
		await title(page).fill('');
		await confirm(page);
		await expect(error(page)).toContainText('needs it to have a title');
		expect(read(obsidian, 'Inbox/Idea.md')).toBe(IDEA);
		await title(page).fill(' Tidy idea ');
		await obsidian.screenshot('2-confirm-title');
		await confirm(page);
		await expect.poll(() => activePath(page)).toBe('main/1c-Tidy idea.md');
		await expect(modal(page)).toHaveCount(0);
		expect(exists(obsidian, 'Inbox/Idea.md')).toBe(false);
		expect(read(obsidian, 'main/1c-Tidy idea.md')).toBe(
			IDEA.replace('[[Welcome]]', '[[1b]]').replace('# Rough', '# Tidy idea'),
		);
		await expect.poll(() => read(obsidian, 'Links.md')).toBe('See [[1c-Tidy idea]] and [[1c-Tidy idea|this]].\n');
		await expectClean(obsidian, '1c-Tidy idea');
		await obsidian.screenshot('3-established');
	});

	test('a note with no heading that counts gets one', async ({ obsidian }) => {
		const { page } = obsidian;
		await ask(obsidian, 'Inbox/Plain.md');
		await pick(page, 'New chain: 2a');
		await page.keyboard.press('Enter');
		await expect.poll(() => activePath(page)).toBe('main/2a-Plain.md');
		expect(read(obsidian, 'main/2a-Plain.md')).toBe('# Plain\n\n## Part\n\nSimilarity 1.\n');
		await expectClean(obsidian, '2a-Plain');
	});

	test('a heading Obsidian has yet to read is corrected, with the title as Obsidian names the file', async ({ obsidian }) => {
		const { page } = obsidian;
		await alwaysUpdateLinks(page);
		await ask(obsidian, 'Inbox/Bare.md');
		await pick(page, 'Next note: 1c');
		await title(page).fill('Tidy\u00a0cafe\u0301');
		await page.evaluate(async () => {
			const { metadataCache, vault } = (window as unknown as { app: SlowApp }).app;
			const work = metadataCache.work.bind(metadataCache);
			metadataCache.work = async (data) => {
				await new Promise((resolve) => setTimeout(resolve, 1500));
				return work(data);
			};
			await vault.process(vault.getFileByPath('Inbox/Bare.md'), () => '# Synced\n\nSimilarity 1.\n');
		});
		await confirm(page);
		await expect.poll(() => activePath(page)).toBe('main/1c-Tidy caf\u00e9.md');
		expect(read(obsidian, 'main/1c-Tidy caf\u00e9.md')).toBe('---\nprevious: "[[1b]]"\n---\n# Tidy caf\u00e9\n\nSimilarity 1.\n');
		await expectClean(obsidian, '1c-Tidy caf\u00e9');
	});

	test('text between two rules at the top is never taken for properties and lost', async ({ obsidian }) => {
		const { page } = obsidian;
		await ask(obsidian, 'Inbox/Ruled.md');
		await pick(page, 'Next note: 1c');
		await confirm(page);
		await expect(error(page)).toContainText('it starts with text between two "---" lines');
		await obsidian.screenshot('rules-refused');
		expect(read(obsidian, 'Inbox/Ruled.md')).toBe(RULED);
	});
});

test.describe('with the title heading check off', () => {
	const OLD = '---\nprevious: "[[1b]]"\n---\n# Another heading\n\nAsleep, similarity 1.\n';
	test.use({ launch: { ...LAUNCH, files: { ...FILES, 'Sleeping/Deep/Old.md': OLD } } });

	test("a branch keeps its text, and Obsidian asks about links if that is the user's setting", async ({ obsidian }) => {
		const { page } = obsidian;
		await ask(obsidian);
		await pick(page, 'Branch: 1a1');
		await expect(modal(page)).toContainText('ID: 1a1');
		await confirm(page);
		await obsidian.screenshot('1-update-links');
		await page.getByRole('button', { name: 'Just once' }).click();
		await expect(modal(page)).toHaveCount(0);
		await expect.poll(() => activePath(page)).toBe('main/1a1-Idea.md');
		await expect.poll(() => read(obsidian, 'Links.md')).toBe('See [[1a1-Idea]] and [[1a1-Idea|this]].\n');
		expect(read(obsidian, 'main/1a1-Idea.md')).toBe(IDEA.replace('[[Welcome]]', '[[1a]]'));
		await expectClean(obsidian, '1a1-Idea');
	});

	test('a sleeping note starts a new chain, leaving the Sleeping folder and losing its previous link', async ({ obsidian }) => {
		const { page } = obsidian;
		await ask(obsidian, 'Sleeping/Deep/Old.md');
		await pick(page, 'New chain: 2a');
		await confirm(page);
		await expect.poll(() => activePath(page)).toBe('main/2a-Old.md');
		expect(exists(obsidian, 'Sleeping/Deep/Old.md')).toBe(false);
		expect(read(obsidian, 'main/2a-Old.md')).toBe('# Another heading\n\nAsleep, similarity 1.\n');
		await expectClean(obsidian, '2a-Old');
	});

	test('offers the new place if the one picked has just been taken', async ({ obsidian }) => {
		const { page } = obsidian;
		await alwaysUpdateLinks(page);
		await ask(obsidian);
		await pick(page, 'Next note: 1c');
		await title(page).fill('Mine');
		await page.evaluate(async () => {
			await (window as unknown as { app: { vault: { create(path: string, text: string): Promise<unknown> } } }).app.vault.create(
				'main/1c-Theirs.md',
				'---\nprevious: "[[1b]]"\n---\n',
			);
		});
		await confirm(page);
		await expect(error(page)).toHaveText('1c has just been taken. Select "Establish" again to use 1b1 instead.');
		await expect(modal(page)).toContainText('ID: 1b1');
		await expect(title(page)).toHaveValue('Mine');
		await obsidian.screenshot('taken');
		expect(read(obsidian, 'Inbox/Idea.md')).toBe(IDEA);
		await confirm(page);
		await expect.poll(() => activePath(page)).toBe('main/1b1-Mine.md');
		await expectClean(obsidian, '1b1-Mine');
	});

	test('a failure leaves the note as it was and the modal open, to try again', async ({ obsidian }) => {
		const { page } = obsidian;
		await alwaysUpdateLinks(page);
		await ask(obsidian);
		await page.evaluate(() => {
			const { fileManager } = (window as unknown as { app: { fileManager: Record<string, unknown> } }).app;
			// Hides the real one, which is on the prototype, until deleted.
			fileManager.renameFile = () => Promise.reject(new Error('disk full'));
		});
		await pick(page, 'Next note: 1c');
		await title(page).fill('Mine');
		await confirm(page);
		await expect(error(page)).toHaveText("Couldn't establish the note: disk full");
		await expect(title(page)).toHaveValue('Mine');
		await obsidian.screenshot('failed');
		expect(read(obsidian, 'Inbox/Idea.md')).toBe(IDEA);
		await page.evaluate(() => {
			delete (window as unknown as { app: { fileManager: Record<string, unknown> } }).app.fileManager.renameFile;
		});
		await confirm(page);
		await expect.poll(() => activePath(page)).toBe('main/1c-Mine.md');
	});

	test('a note that moved while updating links failed is established, and the user is told', async ({ obsidian }) => {
		const { page } = obsidian;
		await ask(obsidian);
		await page.evaluate(() => {
			const { app } = window as unknown as ObsidianWindow;
			if (app) app.fileManager.updateAllLinks = () => Promise.reject(new Error('disk full'));
		});
		await pick(page, 'Next note: 1c');
		await confirm(page);
		await expect(
			page.locator('.notice', { hasText: 'The note is established, but links to it may not be updated: disk full' }),
		).toBeVisible();
		await expect(modal(page)).toHaveCount(0);
		expect(read(obsidian, 'main/1c-Idea.md')).toBe(IDEA.replace('[[Welcome]]', '[[1b]]'));
	});
});

/** The parts of Obsidian that a test slows the reading of notes with. */
interface SlowApp {
	metadataCache: { work(data: ArrayBuffer): Promise<unknown> };
	vault: { getFileByPath(path: string): object | null; process(file: object | null, change: () => string): Promise<string> };
}
