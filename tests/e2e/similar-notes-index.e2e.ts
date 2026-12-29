import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures';
import type { Obsidian } from './support/fixtures';
import { fingerprint } from '../../src/similar-notes/note-text';

/** A made-up key, unlike anything else in the vault. */
const KEY = 'pa-E2eMadeUpVoyageKey';

const LAUNCH = {
	vault: 'basic',
	settings: { mainNotesFolder: 'main', sleepingFolder: 'Sleeping', similarNotes: true, voyageKeySecret: 'voyage' },
	secrets: { voyage: KEY },
};
const FIXED = '---\nprevious: "[[1a]]"\n---\n# Second note\n';
/** Three sleeping notes too long to share a request, so preparing takes several. */
const LONG = Object.fromEntries(['Ash', 'Birch', 'Cedar'].map((name) => [`Sleeping/${name}.md`, name.repeat(5000)]));

const panel = (page: Page) => page.locator('.compass-lint-panel');

async function openTab(obsidian: Obsidian): Promise<void> {
	await obsidian.runCommand('Compass: Show lint issues for all notes');
	const tab = obsidian.page.locator('.compass-lint-toolbar').getByRole('tab', { name: 'Similar notes' });
	// Again if the command, which finishes in its own time, selects its tab last.
	await expect(async () => {
		// By keyboard, as after a reload Obsidian's notice about unencrypted secrets covers the tab.
		await tab.press('Enter');
		await expect(tab).toHaveAttribute('aria-selected', 'true', { timeout: 500 });
		await obsidian.page.waitForTimeout(200);
		await expect(tab).toHaveAttribute('aria-selected', 'true', { timeout: 500 });
	}).toPass();
}

/** Clicks **Find similar notes** in Settings, turning it on or off. */
async function toggle(obsidian: Obsidian): Promise<void> {
	const settings = await obsidian.openSettings('Compass');
	await settings.setting('Find similar notes').locator('.checkbox-container').click();
	await settings.close();
}

/** Past the second a re-lint waits, and long enough for a request that shouldn't be made to arrive. */
const wait = (page: Page) => page.waitForTimeout(2000);

const indexFolder = (vaultPath: string) => path.join(vaultPath, 'compass-embeddings');

function indexFiles(vaultPath: string): string[] {
	const folder = indexFolder(vaultPath);
	return existsSync(folder) ? readdirSync(folder).map((name) => readFileSync(path.join(folder, name), 'utf8')) : [];
}

const indexedNotes = (vaultPath: string) =>
	indexFiles(vaultPath)
		.flatMap((content) => (JSON.parse(content) as { entries: { note: string }[] }).entries.map(({ note }) => note))
		.sort();

test.describe('with clean main notes', () => {
	test.use({
		launch: {
			...LAUNCH,
			files: {
				'main/1b.md': FIXED,
				'main/1c-A title.md': '---\nprevious: "[[1b]]"\nsecret-property: hidden\n---\nThe body.\n',
				'Sleeping/Deep/An idea.md': 'Not settled.',
				// The same text as the other one, but a note of its own.
				'Sleeping/Twin/An idea.md': 'Not settled.',
				'Inbox/Private.md': 'Never sent.',
			},
		},
	});

	test('prepares main notes and sleeping notes once, and not again after a restart', async ({ obsidian, voyage }) => {
		const { page, vaultPath } = obsidian;
		await openTab(obsidian);
		await expect(panel(page)).toContainText('Ready: 6 notes prepared. Run "Find similar notes"');
		await obsidian.screenshot('ready');

		expect(voyage.requests).toHaveLength(1);
		expect(voyage.requests[0]).toMatchObject({ path: '/v1/embeddings', authorization: `Bearer ${KEY}` });
		expect(voyage.requests[0]?.body).toEqual({
			model: 'voyage-4-large',
			truncation: true,
			input: expect.any(Array) as string[],
		});
		expect(voyage.texts().sort()).toEqual([
			'# First branch',
			'# Second note',
			'# Topic',
			'A title\n\nThe body.',
			'An idea\n\nNot settled.',
			'An idea\n\nNot settled.',
		]);
		expect(indexedNotes(vaultPath)).toEqual([
			'Sleeping/Deep/An idea.md',
			'Sleeping/Twin/An idea.md',
			'main/1.md',
			'main/1a.md',
			'main/1b.md',
			'main/1c-A title.md',
		]);
		for (const content of indexFiles(vaultPath)) expect(content).not.toContain(KEY);

		await toggle(obsidian);
		await expect(page.getByRole('tab', { name: 'Similar notes' })).toHaveCount(0);
		expect(indexFiles(vaultPath)).toHaveLength(1);
		await toggle(obsidian);
		await openTab(obsidian);
		await expect(panel(page)).toContainText('Ready: 6 notes');

		await obsidian.reload();
		await openTab(obsidian);
		await expect(panel(page)).toContainText('Ready: 6 notes');
		expect(voyage.requests).toHaveLength(1);
	});
});

test.describe('once every note is ready', () => {
	test.use({
		launch: {
			...LAUNCH,
			controlClock: true,
			files: {
				'main/1b.md': FIXED,
				'main/1c-A title.md': '---\nprevious: "[[1b]]"\nmood: calm\n---\nThe body.\n',
				'Sleeping/Old.md': 'To delete.',
				'Sleeping/Asleep.md': 'Keeps its text.',
				'Sleeping/Deep/Other.md': 'Stays.',
			},
		},
	});

	test('sends an edited note once editing settles, and nothing for a changed property, a move or a deletion', async ({
		obsidian,
		voyage,
	}) => {
		const { page, vaultPath } = obsidian;
		await openTab(obsidian);
		await expect(panel(page)).toContainText('Ready: 7 notes');
		voyage.requests.length = 0;

		await page.evaluate(async () => {
			const { vault, fileManager } = (window as unknown as { app: VaultApp }).app;
			await vault.process(vault.getFileByPath('main/1c-A title.md'), (text) => text.replace('calm', 'bright'));
			await fileManager.renameFile(vault.getFileByPath('Sleeping/Asleep.md'), 'Sleeping/Deep/Asleep.md');
			await vault.delete(vault.getFileByPath('Sleeping/Old.md'), true);
		});
		await expect(panel(page)).toContainText('Ready: 6 notes prepared. Run');

		await obsidian.openNote('main/1b.md');
		await expect(page.locator('.workspace-leaf.mod-active .view-header-title')).toHaveText('1b');
		await page.locator('.workspace-leaf.mod-active .cm-content').click();
		await page.keyboard.press('ControlOrMeta+End');
		await page.keyboard.insertText('More text.');
		await expect(panel(page)).toContainText('Ready: 5 notes prepared. 1 changed note is to be updated soon.');
		await obsidian.screenshot('settling');
		// Still being edited.
		await obsidian.passTime(20);
		await wait(page);
		expect(voyage.requests).toEqual([]);
		await page.keyboard.insertText(' And more.');
		// Obsidian saves it a few seconds later. Writing and noticing the file take real time, so let both finish before
		// going on, or a slow machine would settle on the first edit.
		await expect
			.poll(async () => {
				await obsidian.passTime(1);
				return readFileSync(path.join(vaultPath, 'main/1b.md'), 'utf8');
			}, { intervals: [500] })
			.toContain('And more.');
		await wait(page);
		await obsidian.passTime(17);
		await wait(page);
		expect(voyage.requests).toEqual([]);

		await obsidian.passTime(12);
		await expect.poll(() => voyage.requests.length).toBe(1);
		await expect(panel(page)).toContainText('Ready: 6 notes prepared. Run');
		expect(voyage.texts()).toEqual(['# Second note\nMore text. And more.']);

		// One entry each: none for the deleted note or the moved note's old path.
		await obsidian.passTime(60);
		await expect
			.poll(() => indexedNotes(vaultPath))
			.toEqual(['Sleeping/Deep/Asleep.md', 'Sleeping/Deep/Other.md', 'main/1.md', 'main/1a.md', 'main/1b.md', 'main/1c-A title.md']);
		await wait(page);
		expect(voyage.requests).toHaveLength(1);
	});

	test('uses an index file that arrives by sync with a new note, without sending the note', async ({ obsidian, voyage }) => {
		const { page, vaultPath } = obsidian;
		await openTab(obsidian);
		await expect(panel(page)).toContainText('Ready: 7 notes');
		voyage.requests.length = 0;

		const [file] = readdirSync(indexFolder(vaultPath));
		const { version, entries } = JSON.parse(readFileSync(path.join(indexFolder(vaultPath), file!), 'utf8')) as {
			version: number;
			entries: { note: string; fingerprint: string }[];
		};
		const twin = entries.find(({ note }) => note === 'Sleeping/Old.md')!;
		writeFileSync(
			path.join(indexFolder(vaultPath), 'embeddings-0-other-device.json'),
			JSON.stringify({ version, entries: [{ ...twin, note: 'Sleeping/New.md', fingerprint: fingerprint('New\n\nFrom afar.') }] }),
		);
		writeFileSync(path.join(vaultPath, 'Sleeping', 'New.md'), 'From afar.');
		await expect(panel(page)).toContainText('Ready: 8 notes prepared. Run');
		expect(voyage.requests).toEqual([]);
	});
});

test.describe('when index files sync before the notes', () => {
	test.use({ launch: { ...LAUNCH, controlClock: true, files: { 'main/1b.md': FIXED, 'Sleeping/Old.md': 'As it was.' } } });

	/** Writes the index file as another device would, with `note` given an entry for `text`. */
	function syncEntry(vaultPath: string, note: string, text: string): void {
		const [name] = readdirSync(indexFolder(vaultPath));
		const file = path.join(indexFolder(vaultPath), name!);
		const { version, entries } = JSON.parse(readFileSync(file, 'utf8')) as {
			version: number;
			entries: { note: string; fingerprint: string }[];
		};
		const synced = { ...entries[0]!, note, fingerprint: fingerprint(text) };
		writeFileSync(file, JSON.stringify({ version, entries: [...entries.filter((entry) => entry.note !== note), synced] }));
	}

	test('keeps the entry of a note this device does not have', async ({ obsidian, voyage }) => {
		const { page, vaultPath } = obsidian;
		await openTab(obsidian);
		await expect(panel(page)).toContainText('Ready: 4 notes');
		voyage.requests.length = 0;

		syncEntry(vaultPath, 'Sleeping/Afar.md', 'Afar\n\nFrom afar.');
		// Past the 30 seconds after which entries are removed.
		await obsidian.passTime(40);
		await wait(page);
		expect(indexedNotes(vaultPath)).toContain('Sleeping/Afar.md');
		writeFileSync(path.join(vaultPath, 'Sleeping', 'Afar.md'), 'From afar.');
		await expect(panel(page)).toContainText('Ready: 5 notes prepared. Run');
		expect(voyage.requests).toEqual([]);
	});

	test('keeps the new entry of an edited note until the edit arrives', async ({ obsidian, voyage }) => {
		const { page, vaultPath } = obsidian;
		await openTab(obsidian);
		await expect(panel(page)).toContainText('Ready: 4 notes');
		voyage.requests.length = 0;

		const edited = 'Old\n\nAs it is now.';
		syncEntry(vaultPath, 'Sleeping/Old.md', edited);
		// Past the minute in which changes are saved.
		await obsidian.passTime(70);
		await wait(page);
		expect(indexFiles(vaultPath).join('')).toContain(fingerprint(edited));
		await expect(panel(page)).toContainText('Ready: 3 notes prepared. 1 changed note is to be updated soon.');
		writeFileSync(path.join(vaultPath, 'Sleeping', 'Old.md'), 'As it is now.');
		await expect(panel(page)).toContainText('Ready: 4 notes prepared. Run');
		expect(voyage.requests).toEqual([]);
	});
});

test.describe('with notes that take several requests', () => {
	test.use({ launch: { ...LAUNCH, controlClock: true, files: { 'main/1b.md': FIXED, ...LONG } } });

	test('shows progress and carries on after a restart where it stopped', async ({ obsidian, voyage }) => {
		const { page, vaultPath } = obsidian;
		await openTab(obsidian);
		await expect(panel(page)).toContainText('Ready: 6 notes');
		const all = voyage.texts();
		expect(all).toHaveLength(6);
		expect(voyage.requests.length).toBeGreaterThan(2);

		// Start again from nothing, holding the answers after the first.
		await toggle(obsidian);
		await page.evaluate(async () => {
			const { vault } = (window as unknown as { app: { vault: FolderVault } }).app;
			await vault.delete(vault.getFolderByPath('compass-embeddings'), true);
		});
		voyage.requests.length = 0;
		voyage.hold();
		await toggle(obsidian);
		await openTab(obsidian);
		await expect(panel(page)).toHaveText('Preparing your notes: 0 of 6');
		await expect.poll(() => voyage.requests.length).toBe(1);
		voyage.release();
		voyage.hold();
		await expect.poll(() => voyage.requests.length).toBe(2);
		const saved = voyage.requests[0]?.body.input ?? [];
		await expect(panel(page)).toHaveText(`Preparing your notes: ${saved.length} of 6`);
		await obsidian.screenshot('progress');
		// Saved about every 10 seconds.
		await obsidian.passTime(10);
		await expect.poll(() => indexedNotes(vaultPath).length).toBe(saved.length);

		voyage.requests.length = 0;
		await obsidian.reload();
		voyage.release();
		await openTab(obsidian);
		await expect(panel(page)).toContainText('Ready: 6 notes');
		expect(voyage.texts().sort()).toEqual(all.filter((text) => !saved.includes(text)).sort());
	});

	test('stops sending when turned off', async ({ obsidian, voyage }) => {
		const { page } = obsidian;
		await openTab(obsidian);
		await expect(panel(page)).toContainText('Ready: 6 notes');
		// New text for every long note, so there is more to send.
		await toggle(obsidian);
		await page.evaluate(async (names) => {
			const { vault } = (window as unknown as { app: { vault: FolderVault } }).app;
			for (const name of names) await vault.adapter.write(name, 'New'.repeat(8000) + name);
		}, Object.keys(LONG));
		voyage.requests.length = 0;
		voyage.hold();
		await toggle(obsidian);
		await expect.poll(() => voyage.requests.length).toBe(1);
		await toggle(obsidian);
		voyage.release();
		await wait(page);
		expect(voyage.requests).toHaveLength(1);
	});
});

test.describe('with notes in Japanese', () => {
	const files = Object.fromEntries(['一', '二', '三'].map((name) => [`Sleeping/${name}.md`, '眠'.repeat(4000)]));
	test.use({ launch: { ...LAUNCH, files: { 'main/1b.md': FIXED, ...files } } });

	test('sends less at a time, as such text takes more tokens', async ({ obsidian, voyage }) => {
		await openTab(obsidian);
		await expect(panel(obsidian.page)).toContainText('Ready: 6 notes');
		expect(voyage.texts()).toHaveLength(6);
		for (const { body } of voyage.requests) expect(Buffer.byteLength(body.input.join(''))).toBeLessThanOrEqual(30_000);
	});
});

test.describe('when the index files fail to save', () => {
	test.use({ launch: { ...LAUNCH, files: { 'main/1b.md': FIXED } } });

	test('saves what was prepared once they can be, without sending it again', async ({ obsidian, voyage }) => {
		const { page, vaultPath } = obsidian;
		await openTab(obsidian);
		await expect(panel(page)).toContainText('Ready: 3 notes');
		await toggle(obsidian);
		await page.evaluate(async () => {
			const { vault } = (window as unknown as { app: { vault: FolderVault } }).app;
			await vault.delete(vault.getFolderByPath('compass-embeddings'), true);
			// Hides the vault's own method until it is deleted below.
			vault.create = () => Promise.reject(new Error('locked'));
		});
		voyage.requests.length = 0;
		await toggle(obsidian);
		await openTab(obsidian);
		await expect(panel(page)).toContainText('Preparing your notes has stopped.');
		expect(voyage.texts()).toHaveLength(3);
		expect(indexedNotes(vaultPath)).toEqual([]);

		await page.evaluate(() => {
			delete (window as unknown as { app: { vault: FolderVault } }).app.vault.create;
		});
		await toggle(obsidian);
		await toggle(obsidian);
		await openTab(obsidian);
		await expect(panel(page)).toContainText('Ready: 3 notes');
		expect(voyage.texts()).toHaveLength(3);
		expect(indexedNotes(vaultPath)).toEqual(['main/1.md', 'main/1a.md', 'main/1b.md']);
	});
});

test.describe('with a lint issue', () => {
	test.use({ launch: { ...LAUNCH, controlClock: true } });

	test('sends nothing until it is fixed, links to it, then starts by itself', async ({ obsidian, voyage }) => {
		const { page, vaultPath } = obsidian;
		await openTab(obsidian);
		await expect(panel(page)).toContainText('on hold while your main notes have lint issues');
		await obsidian.screenshot('on-hold');
		await wait(page);
		expect(voyage.requests).toEqual([]);
		expect(existsSync(indexFolder(vaultPath))).toBe(false);

		await panel(page).getByText('Show lint issues').click();
		await expect(panel(page)).toContainText('Missing previous link');
		await panel(page).locator('a.internal-link', { hasText: '1b' }).click();
		await expect(page.locator('.workspace-leaf.mod-active .view-header-title')).toHaveText('1b');
		await page.locator('.workspace-leaf.mod-active .cm-content').click();
		await page.keyboard.press('ControlOrMeta+a');
		await page.keyboard.insertText(FIXED);
		await openTab(obsidian);
		// The other two at once, and the edited one when editing has settled.
		await expect(panel(page)).toContainText('Ready: 2 notes prepared. 1 changed note');
		expect(voyage.texts()).toHaveLength(2);
		await obsidian.passTime(30);
		await expect(panel(page)).toContainText('Ready: 3 notes');
		expect(voyage.texts()).toHaveLength(3);
	});
});

test.describe('when Voyage rejects the key', () => {
	test.use({ launch: { ...LAUNCH, files: { 'main/1b.md': FIXED } } });

	test('stops at once, tells the user once and starts again with Try again, without showing the key', async ({ obsidian, voyage }) => {
		const { page, vaultPath } = obsidian;
		voyage.status = 401;
		// The first try, as Obsidian starts, may have been answered already: start again without what it saved.
		await toggle(obsidian);
		await page.evaluate(async () => {
			const { vault } = (window as unknown as { app: { vault: FolderVault } }).app;
			const folder = vault.getFolderByPath('compass-embeddings');
			if (folder) await vault.delete(folder, true);
		});
		voyage.requests.length = 0;
		const notice = page.locator('.notice', { hasText: 'Similar notes: Preparing your notes has stopped. Voyage rejected your key.' });
		// Answered only once Settings is closed, as a notice shows in the window in use.
		voyage.hold();
		await toggle(obsidian);
		await expect.poll(() => voyage.requests.length).toBe(1);
		voyage.release();
		await expect(notice).toHaveCount(1);
		await openTab(obsidian);
		await expect(panel(page)).toHaveText(
			'Preparing your notes has stopped. Voyage rejected your key. Check it in Settings → Compass.Try again',
		);
		await expect(page.locator('body')).not.toContainText(KEY);
		await obsidian.screenshot('rejected-key');
		expect(existsSync(indexFolder(vaultPath))).toBe(false);
		await wait(page);
		expect(voyage.requests).toHaveLength(1);
		// Rejected again, which the user, looking at the tab, needn't be told.
		await panel(page).getByText('Try again').press('Enter');
		await expect.poll(() => voyage.requests.length).toBe(2);
		await wait(page);
		await expect(panel(page)).toContainText('Preparing your notes has stopped.');
		expect(await notice.count()).toBeLessThanOrEqual(1);

		voyage.status = 200;
		await panel(page).getByText('Try again').press('Enter');
		await expect(panel(page)).toContainText('Ready: 3 notes');
	});
});

test.describe('when Voyage fails for a while', () => {
	test.use({ launch: { ...LAUNCH, controlClock: true, files: { 'main/1b.md': FIXED, 'Sleeping/New.md': 'As it was.' } } });

	test('tries again by itself, quietly', async ({ obsidian, voyage }) => {
		const { page, vaultPath } = obsidian;
		await openTab(obsidian);
		await expect(panel(page)).toContainText('Ready: 4 notes');
		voyage.requests.length = 0;
		voyage.status = 500;
		writeFileSync(path.join(vaultPath, 'Sleeping', 'New.md'), 'As it is now.');
		await expect(panel(page)).toContainText('1 changed note is to be updated soon.');
		await obsidian.passTime(30);
		await expect(panel(page)).toHaveText(
			"Preparing your notes: 3 of 4. Voyage isn't answering as expected, so Compass will try again soon.",
		);
		expect(voyage.requests).toHaveLength(1);
		await obsidian.screenshot('trying-again');
		await expect(page.locator('.notice', { hasText: 'has stopped' })).toHaveCount(0);
		voyage.status = 200;
		await obsidian.passTime(10);
		await expect(panel(page)).toContainText('Ready: 4 notes prepared. Run');
		expect(voyage.requests).toHaveLength(2);
	});
});

test.describe('when Voyage refuses a note', () => {
	test.use({ launch: { ...LAUNCH, controlClock: true, files: { 'main/1b.md': FIXED, 'Sleeping/Odd.md': 'Odd.', 'Sleeping/Fine.md': 'Fine.' } } });

	test('names it, carries on with the rest, and sends it again when asked to', async ({ obsidian, voyage }) => {
		const { page, vaultPath } = obsidian;
		await openTab(obsidian);
		await expect(panel(page)).toContainText('Ready: 5 notes');
		voyage.refuse = 'Refuse me';
		writeFileSync(path.join(vaultPath, 'Sleeping', 'Odd.md'), 'Refuse me.');
		writeFileSync(path.join(vaultPath, 'Sleeping', 'Fine.md'), 'Fine again.');
		await expect(panel(page)).toContainText('2 changed notes are to be updated soon.');
		await obsidian.passTime(30);
		await expect(panel(page)).toContainText('Ready: 4 notes prepared. Run');
		await expect(panel(page)).toContainText('Voyage refused these notes.');
		await expect(page.locator('.compass-similar-skipped-note')).toHaveText(['Odd']);
		expect(voyage.texts()).toContain('Fine\n\nFine again.');
		await obsidian.screenshot('refused-note');

		voyage.refuse = null;
		await panel(page).getByText('Try these notes again').press('Enter');
		await expect(panel(page)).toContainText('Ready: 5 notes prepared. Run');
		await expect(page.locator('.compass-similar-skipped')).toHaveCount(0);
	});

	test('sends it again when asked for notes similar to it', async ({ obsidian, voyage }) => {
		const { page, vaultPath } = obsidian;
		await openTab(obsidian);
		await expect(panel(page)).toContainText('Ready: 5 notes');
		voyage.refuse = 'Refuse me';
		writeFileSync(path.join(vaultPath, 'Sleeping', 'Odd.md'), 'Refuse me.');
		await expect(panel(page)).toContainText('1 changed note is to be updated soon.');
		await obsidian.passTime(30);
		await expect(page.locator('.compass-similar-skipped-note')).toHaveText(['Odd']);
		await obsidian.openNote('Sleeping/Odd.md');
		await obsidian.runCommand('Compass: Find similar notes');
		const failed = panel(page).getByText("Couldn't find notes similar to");
		await expect(failed).toBeVisible();
		await obsidian.screenshot('asked-about-refused-note');

		voyage.refuse = null;
		await panel(page).getByText('Try again', { exact: true }).press('Enter');
		await expect(page.locator('.compass-similar-new-chain')).toBeVisible();
		await expect(failed).toHaveCount(0);
		await expect(page.locator('.compass-similar-skipped')).toHaveCount(0);
		await obsidian.screenshot('found-after-try-again');
	});

	test('goes on preparing after it had stopped, when asked to try the note again', async ({ obsidian, voyage }) => {
		const { page, vaultPath } = obsidian;
		await openTab(obsidian);
		await expect(panel(page)).toContainText('Ready: 5 notes');
		voyage.refuse = 'Refuse me';
		writeFileSync(path.join(vaultPath, 'Sleeping', 'Odd.md'), 'Refuse me.');
		await expect(panel(page)).toContainText('1 changed note is to be updated soon.');
		await obsidian.passTime(30);
		await expect(page.locator('.compass-similar-skipped-note')).toHaveText(['Odd']);
		voyage.status = 401;
		writeFileSync(path.join(vaultPath, 'Sleeping', 'Fine.md'), 'Fine again.');
		await expect(panel(page)).toContainText('1 changed note is to be updated soon.');
		await obsidian.passTime(30);
		await expect(panel(page)).toContainText('Preparing your notes has stopped.');
		await obsidian.screenshot('stopped-with-refused-note');

		voyage.status = 200;
		voyage.refuse = null;
		await panel(page).getByText('Try these notes again').press('Enter');
		await expect(panel(page)).toContainText('Ready: 5 notes prepared. Run');
		await expect(page.locator('.compass-similar-skipped')).toHaveCount(0);
	});
});

for (const [mainNotesFolder, message] of [
	['', 'Set your main notes folder in Settings → Compass to use Similar notes.'],
	['Gone', 'Main notes folder not found: "Gone"'],
] as const) {
	test.describe(`with the main notes folder set to "${mainNotesFolder}"`, () => {
		test.use({ launch: { ...LAUNCH, settings: { ...LAUNCH.settings, mainNotesFolder } } });

		test('says so and sends nothing', async ({ obsidian, voyage }) => {
			await openTab(obsidian);
			await expect(panel(obsidian.page)).toHaveText(message);
			await wait(obsidian.page);
			expect(voyage.requests).toEqual([]);
		});
	});
}

interface VaultApp {
	vault: {
		getFileByPath(path: string): object | null;
		process(file: object | null, change: (text: string) => string): Promise<string>;
		delete(file: object | null, force: boolean): Promise<void>;
	};
	fileManager: { renameFile(file: object | null, path: string): Promise<void> };
}

interface FolderVault {
	getFolderByPath(path: string): object | null;
	delete(file: object | null, force: boolean): Promise<void>;
	create?: () => Promise<never>;
	adapter: { write(path: string, content: string): Promise<void> };
}
