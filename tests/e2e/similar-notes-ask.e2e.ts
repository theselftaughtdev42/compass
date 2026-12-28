import { existsSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures';
import type { Obsidian } from './support/fixtures';
import type { ObsidianWindow } from './support/obsidian';

const LAUNCH = {
	vault: 'basic',
	settings: { mainNotesFolder: 'main', sleepingFolder: 'Sleeping', similarNotes: true, voyageKeySecret: 'voyage' },
	secrets: { voyage: 'pa-E2eMadeUpVoyageKey' },
};
/** What the fake Voyage makes of a text that says how similar it is is in `support/fake-voyage.ts`. */
const IDEA = 'My idea, similarity 1.';
const FILES = {
	'main/1b.md': '---\nprevious: "[[1a]]"\n---\nThe last note, similarity 0.9.\n',
	'main/1a.md': '---\nprevious: "[[1]]"\n---\nIts next note exists, similarity 0.7.\n',
	'Sleeping/Old.md': 'Asleep, similarity 0.85.',
	'Sleeping/Far.md': 'Below the cutoff, similarity 0.5.',
	'Inbox/Idea.md': IDEA,
};

const panel = (page: Page) => page.locator('.compass-lint-panel');
const similar = (page: Page) => page.locator('.compass-similar-note');
const newChain = (page: Page) => page.locator('.compass-similar-new-chain');
const sleepButton = (page: Page) => panel(page).getByRole('button', { name: 'Put to sleep' });
const menuItem = (page: Page) => page.locator('.menu .menu-item', { hasText: 'Find similar notes' });
const activePath = (page: Page) =>
	page.evaluate(() => (window as unknown as ObsidianWindow).app?.workspace.getActiveFile()?.path);

/** Obsidian's own vault, for changes a user can't make quickly. Don't return a file from it: Playwright would copy all it links to. */
const vaultOf = (page: Page) => page.evaluateHandle(() => (window as unknown as { app: { vault: TestVault } }).app.vault);

async function open(obsidian: Obsidian, note: string): Promise<void> {
	await obsidian.openNote(note);
	await expect.poll(() => activePath(obsidian.page)).toBe(note);
}

async function ask(obsidian: Obsidian, note = 'Inbox/Idea.md'): Promise<void> {
	await open(obsidian, note);
	await obsidian.runCommand('Compass: Find similar notes');
	await expect(obsidian.page.getByRole('tab', { name: 'Similar notes' })).toHaveAttribute('aria-selected', 'true');
}

/** Selects the Similar notes tab without asking, by keyboard, as a notice can cover it. */
const showTab = (page: Page) => page.getByRole('tab', { name: 'Similar notes' }).press('Enter');

async function rightClick(page: Page, note: string): Promise<void> {
	const collapsed = page.locator('.nav-folder.is-collapsed > .nav-folder-title');
	while (await collapsed.count()) await collapsed.first().click();
	await page.locator(`.nav-file-title[data-path="${note}"]`).click({ button: 'right' });
	await expect(page.locator('.menu')).toBeVisible();
}

/** Turns **Find similar notes** on or off in Settings. */
async function toggle(obsidian: Obsidian): Promise<void> {
	const settings = await obsidian.openSettings('Compass');
	await settings.setting('Find similar notes').locator('.checkbox-container').click();
	await settings.close();
}

test.describe('with clean main notes', () => {
	test.use({ launch: { ...LAUNCH, files: FILES } });

	test('lists similar notes by command, with their places, keeps them, and puts the note to sleep', async ({ obsidian, voyage }) => {
		const { page, vaultPath } = obsidian;
		await open(obsidian, 'Inbox/Idea.md');
		await expect.poll(() => voyage.texts().length).toBe(5);
		expect(voyage.texts().join()).not.toContain(IDEA);

		await ask(obsidian);
		await expect(similar(page)).toHaveText(['1bStrongNext note: 1c', 'OldStrongSleeping', '1aWeakBranch: 1a1']);
		await expect(panel(page).locator('.compass-lint-summary')).toHaveText('Idea');
		await expect(newChain(page)).toHaveText('New chain: 2a');
		await expect(sleepButton(page)).toBeVisible();
		await obsidian.screenshot('1-results');
		expect(voyage.requests.at(-1)).toMatchObject({
			body: { model: 'voyage-4-large', truncation: true, input: [`Idea\n\n${IDEA}`] },
		});
		expect(voyage.requests.at(-1)?.body).not.toHaveProperty('input_type');
		const sent = voyage.requests.length;

		await similar(page).locator('a', { hasText: '1b' }).click();
		await expect.poll(() => activePath(page)).toBe('main/1b.md');
		await expect(similar(page)).toHaveCount(3);
		await obsidian.runCommand('Compass: Toggle panel');
		await expect(panel(page)).toHaveCount(0);
		await obsidian.runCommand('Compass: Toggle panel');
		await showTab(page);
		await expect(similar(page)).toHaveCount(3);

		// Places follow the main notes.
		await (await vaultOf(page)).evaluate(async (vault) => {
			await vault.create('main/1c.md', '---\nprevious: "[[1b]]"\n---\n');
		});
		await expect(similar(page).first()).toHaveText('1bStrongBranch: 1b1');

		await sleepButton(page).click();
		await expect.poll(() => existsSync(path.join(vaultPath, 'Sleeping/Idea.md'))).toBe(true);
		await expect(sleepButton(page)).toHaveCount(0);
		await expect(similar(page)).toHaveCount(3);
		await obsidian.screenshot('2-asleep');
		expect(voyage.requests).toHaveLength(sent);
	});

	test('asks about a sleeping note by right-click, and refuses a main note', async ({ obsidian, voyage }) => {
		const { page } = obsidian;
		await rightClick(page, 'main/1a.md');
		await expect(page.locator('.menu .menu-item', { hasText: 'New branch' })).toBeVisible();
		await expect(menuItem(page)).toHaveCount(0);
		await expect(async () => {
			await page.keyboard.press('Escape');
			await expect(page.locator('.menu')).toBeHidden({ timeout: 1000 });
		}).toPass();

		await expect.poll(() => voyage.texts().length).toBe(5);
		await rightClick(page, 'Sleeping/Old.md');
		await obsidian.screenshot('1-menu');
		await menuItem(page).click();
		await expect(similar(page).locator('a')).toHaveText(['1b', '1a', 'Far']);
		await expect(sleepButton(page)).toHaveCount(0);
		await expect(newChain(page)).toBeVisible();
		expect(voyage.texts()).toHaveLength(5);

		await open(obsidian, 'main/1a.md');
		await obsidian.runCommand('Compass: Find similar notes');
		await expect(page.locator('.notice', { hasText: '"1a" is already a main note' })).toBeVisible();
		await obsidian.screenshot('2-main-note-refused');
	});

	test('says why a request failed, and tries again', async ({ obsidian, voyage }) => {
		const { page } = obsidian;
		await expect.poll(() => voyage.texts().length).toBe(5);
		voyage.status = 500;
		await ask(obsidian);
		await expect(panel(page)).toContainText(`Couldn't find notes similar to "Idea". Voyage failed to answer as expected.`);
		await obsidian.screenshot('failed');
		voyage.status = 200;
		await panel(page).getByText('Try again').click();
		await expect(similar(page)).toHaveCount(3);
	});

	test('waits for a pending lint, sends what was just typed, and says a note is out of date', async ({ obsidian, voyage }) => {
		const { page } = obsidian;
		await expect.poll(() => voyage.texts().length).toBe(5);
		await open(obsidian, 'Inbox/Idea.md');
		await page.locator('.workspace-leaf.mod-active .cm-content').click();
		await page.keyboard.press('ControlOrMeta+End');
		await page.keyboard.insertText(' Just typed.');
		await (await vaultOf(page)).evaluate((vault) => vault.process(vault.getFileByPath('main/1a.md'), (text) => `${text}More.`));
		await obsidian.runCommand('Compass: Find similar notes');
		await expect(similar(page)).toHaveCount(3);
		await expect(panel(page)).toContainText('Some main notes or sleeping notes are out of date in these results.');
		await obsidian.screenshot('out-of-date');
		expect(voyage.texts().at(-1)).toBe(`Idea\n\n${IDEA} Just typed.`);
	});

	test('lists a note renamed while the request is being sent under its new name', async ({ obsidian, voyage }) => {
		const { page } = obsidian;
		await expect.poll(() => voyage.texts().length).toBe(5);
		voyage.hold();
		await ask(obsidian);
		await expect.poll(() => voyage.texts().length).toBe(6);
		await expect(panel(page)).toHaveText('Finding notes similar to "Idea"…');
		await page.evaluate(async () => {
			const { app } = window as unknown as ObsidianWindow;
			const note = app?.vault.getFileByPath('Sleeping/Old.md');
			if (note) await app?.fileManager.renameFile(note, 'Sleeping/Renamed.md');
		});
		voyage.release();
		await expect(similar(page)).toHaveText(['1bStrongNext note: 1c', 'RenamedStrongSleeping', '1aWeakBranch: 1a1']);
		await expect(similar(page).locator('a')).toHaveCount(3);
		await obsidian.screenshot('renamed-meanwhile');
	});

	test('asks again by itself once a rejected key is replaced', async ({ obsidian, voyage }) => {
		const { page } = obsidian;
		await expect.poll(() => voyage.texts().length).toBe(5);
		voyage.status = 401;
		await ask(obsidian);
		await expect(panel(page)).toContainText('Voyage rejected your key.');
		await obsidian.screenshot('1-rejected');
		voyage.status = 200;
		// As Settings → Keychain does.
		await page.evaluate(() => (window as unknown as ObsidianWindow).app?.secretStorage.setSecret('voyage', 'pa-AnotherMadeUpKey'));
		await expect(similar(page)).toHaveCount(3);
		await obsidian.screenshot('2-new-key');
		expect(voyage.requests.at(-1)?.authorization).toBe('Bearer pa-AnotherMadeUpKey');
	});

	test('says how preparing the notes is going, without results, and has no command when off', async ({ obsidian, voyage }) => {
		const { page } = obsidian;
		await expect.poll(() => voyage.texts().length).toBe(5);
		await toggle(obsidian);
		await open(obsidian, 'Inbox/Idea.md');
		await page.keyboard.press('ControlOrMeta+p');
		await page.locator('.prompt-input').fill('Compass: Find similar notes');
		await expect(page.locator('.suggestion-item', { hasText: 'Find similar notes' })).toHaveCount(0);
		await page.keyboard.press('Escape');
		await rightClick(page, 'Inbox/Idea.md');
		await expect(menuItem(page)).toHaveCount(0);
		await page.keyboard.press('Escape');

		await (await vaultOf(page)).evaluate(async (vault) => {
			const folder = vault.getFolderByPath('compass-embeddings');
			if (folder) await vault.delete(folder, true);
		});
		voyage.hold();
		await toggle(obsidian);
		await ask(obsidian);
		await expect(panel(page)).toHaveText('Preparing your notes: 0 of 5');
		await obsidian.screenshot('preparing');
		voyage.release();
		await expect(similar(page)).toHaveCount(3);
	});
});

test.describe('with another folder of notes to set as the Sleeping folder', () => {
	test.use({ launch: { ...LAUNCH, files: { ...FILES, 'Archive/New.md': 'Not asleep yet, similarity 0.95.' } } });

	test('replaces the results with how preparing the other notes is going, then finds similar notes again', async ({
		obsidian,
		voyage,
	}) => {
		const { page } = obsidian;
		await expect.poll(() => voyage.texts().length).toBe(5);
		await ask(obsidian);
		await expect(similar(page).locator('a')).toHaveText(['1b', 'Old', '1a']);
		voyage.hold();
		const settings = await obsidian.openSettings('Compass');
		await settings.setting('Sleeping folder').locator('input').fill('Archive');
		await settings.close();
		await expect(panel(page)).toHaveText('Preparing your notes: 3 of 4');
		await obsidian.screenshot('1-preparing');
		voyage.release();
		await expect(similar(page).locator('a')).toHaveText(['New', '1b', '1a']);
		await obsidian.screenshot('2-results');
	});
});

test.describe('with nothing similar', () => {
	test.use({ launch: { ...LAUNCH, files: { ...FILES, 'Inbox/Idea.md': 'About something else.' } } });

	test('says so, still offering a new chain and putting the note to sleep', async ({ obsidian }) => {
		const { page } = obsidian;
		await ask(obsidian);
		await expect(panel(page)).toContainText('No similar notes found.');
		await expect(similar(page)).toHaveCount(0);
		await expect(newChain(page)).toHaveText('New chain: 2a');
		await expect(sleepButton(page)).toBeVisible();
		await obsidian.screenshot('nothing-similar');
	});
});

test.describe('with an empty main notes folder', () => {
	test.use({
		launch: {
			...LAUNCH,
			settings: { ...LAUNCH.settings, mainNotesFolder: 'Empty' },
			files: { 'Empty/not-a-note.txt': '', 'Inbox/Idea.md': IDEA },
		},
	});

	test('offers the first chain and putting the note to sleep, sending nothing', async ({ obsidian, voyage }) => {
		const { page } = obsidian;
		await ask(obsidian);
		await expect(panel(page)).toContainText('No similar notes found.');
		await expect(newChain(page)).toHaveText('New chain: 0a');
		await expect(sleepButton(page)).toBeVisible();
		await obsidian.screenshot('empty-folder');
		expect(voyage.requests).toEqual([]);
	});
});

test.describe('with a lint issue', () => {
	test.use({ launch: { ...LAUNCH, files: { ...FILES, 'main/1b.md': 'No previous link, similarity 0.9.' } } });

	test('shows no results but links to the issue, then goes on once it is fixed', async ({ obsidian, voyage }) => {
		const { page } = obsidian;
		await ask(obsidian);
		await expect(panel(page)).toContainText('on hold while your main notes have lint issues');
		await expect(similar(page)).toHaveCount(0);
		await obsidian.screenshot('on-hold');
		expect(voyage.requests).toEqual([]);
		await panel(page).getByText('Show lint issues').click();
		await expect(panel(page)).toContainText('Missing previous link');
		await showTab(page);
		await (await vaultOf(page)).evaluate(
			(vault, fixed) => vault.process(vault.getFileByPath('main/1b.md'), () => fixed),
			FILES['main/1b.md'],
		);
		await expect(similar(page).first()).toBeVisible({ timeout: 45_000 });
		await obsidian.screenshot('fixed');
	});
});

for (const [mainNotesFolder, message] of [
	['', 'Set the main notes folder in Compass settings first'],
	['Gone', 'Main notes folder not found: "Gone"'],
] as const) {
	test.describe(`with the main notes folder set to "${mainNotesFolder}"`, () => {
		test.use({ launch: { ...LAUNCH, settings: { ...LAUNCH.settings, mainNotesFolder }, files: { 'Inbox/Idea.md': IDEA } } });

		test('the command says what to fix', async ({ obsidian, voyage }) => {
			await open(obsidian, 'Inbox/Idea.md');
			await obsidian.runCommand('Compass: Find similar notes');
			await expect(obsidian.page.locator('.notice', { hasText: message })).toBeVisible();
			expect(voyage.requests).toEqual([]);
		});
	});
}

interface TestVault {
	create(path: string, text: string): Promise<unknown>;
	getFileByPath(path: string): object | null;
	getFolderByPath(path: string): object | null;
	process(file: object | null, change: (text: string) => string): Promise<string>;
	delete(file: object | null, force: boolean): Promise<void>;
}
