import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { Page } from '@playwright/test';
import { expect, test } from './support/fixtures';
import type { LintRun, LintState } from '../../src/lint/lint-store';
import type { ObsidianWindow } from './support/obsidian';

/** A made-up key, unlike anything else in the vault. */
const KEY = 'pa-E2eMadeUpVoyageKey';

/** The panel's text once there is a key: the basic vault has a lint issue, so nothing is sent. */
const ON_HOLD = 'on hold while your main notes have lint issues';

const tab = (page: Page, name: string) => page.locator('.compass-lint-toolbar').getByRole('tab', { name });
const panel = (page: Page) => page.locator('.compass-lint-panel');

/** The vault's files, settings folder included, that contain `text`. */
function filesContaining(vaultPath: string, text: string): string[] {
	return readdirSync(vaultPath, { recursive: true, withFileTypes: true })
		.filter((entry) => entry.isFile())
		.map((entry) => path.join(entry.parentPath, entry.name))
		.filter((file) => readFileSync(file).includes(text));
}

type LintStoreWindow = Window & {
	app: { plugins: { plugins: { compass: { lintStore: { run: LintRun | null; state: LintState } } } } };
};

/** The latest lint run, to compare by identity: each lint makes a new one, and nothing in the UI shows it. */
const lintRun = (page: Page) =>
	page.evaluateHandle(() => (window as unknown as LintStoreWindow).app.plugins.plugins.compass.lintStore.run);

const lintState = (page: Page) =>
	page.evaluate(() => (window as unknown as LintStoreWindow).app.plugins.plugins.compass.lintStore.state);

const savedSettings = (vaultPath: string) =>
	JSON.parse(readFileSync(path.join(vaultPath, '.obsidian/plugins/compass/data.json'), 'utf8')) as Record<string, unknown>;

test.describe('from a fresh start', () => {
	test.use({ launch: { vault: 'basic', settings: { mainNotesFolder: 'main' } } });

	test('Similar notes is off until turned on with a key, which stays out of the vault, and hides again when off', async ({
		obsidian,
	}) => {
		const { page, vaultPath } = obsidian;
		await obsidian.runCommand('Compass: Toggle panel');
		await expect(panel(page)).toContainText('1 lint issue in 1 note');
		await expect(tab(page, 'All notes')).toBeVisible();
		await expect(tab(page, 'Similar notes')).toHaveCount(0);

		// A lint can still be due just after startup, while the panel shows the results of the last one.
		await expect.poll(() => lintState(page)).toBe('has-issues');
		const runBefore = await lintRun(page);

		const settings = await obsidian.openSettings('Compass');
		const similarNotes = settings.setting('Find similar notes');
		await expect(similarNotes).toContainText('sends the text of your main notes and sleeping notes to Voyage');
		await expect(similarNotes).toContainText('any other note only when you ask about it');
		await expect(similarNotes.locator('.checkbox-container')).not.toHaveClass(/is-enabled/);
		await expect(settings.setting('Voyage key')).toContainText('trains its models on what it is sent unless you opt out');
		await expect(settings.setting('Voyage key')).toContainText('needs a payment card on file');
		await expect(settings.setting('Index folder')).toContainText('safe to delete');
		await expect(settings.setting('Index folder')).toContainText('Sync all other types');

		await similarNotes.locator('.checkbox-container').click();
		await expect(tab(page, 'Similar notes')).toBeVisible();
		await expect(tab(page, 'All notes')).toHaveAttribute('aria-selected', 'true');
		await tab(page, 'Similar notes').click();
		await expect(panel(page)).toHaveText('Similar notes needs your Voyage key. Add it in Settings → Compass.');
		await obsidian.screenshot('1-needs-key');

		await settings.page.bringToFront();
		await settings.setting('Voyage key').getByRole('button', { name: 'Link...' }).click();
		const addSecret = settings.page.locator('.modal', { hasText: 'Add secret' }).last();
		await addSecret.getByPlaceholder('secret-name').fill('my-voyage-key');
		await addSecret.locator('input[type="password"]').fill(KEY);
		await addSecret.getByRole('button', { name: 'Save' }).click();
		await expect(panel(page)).toContainText(ON_HOLD);
		await settings.setting('Voyage key').scrollIntoViewIfNeeded();
		await settings.screenshot('2-key-added');
		await obsidian.screenshot('2-key-set');

		await expect.poll(() => savedSettings(vaultPath)).toMatchObject({ similarNotes: true, voyageKeySecret: 'my-voyage-key' });
		const stored = await page.evaluate(() =>
			(window as unknown as ObsidianWindow).app?.secretStorage.getSecret('my-voyage-key'),
		);
		expect(stored).toBe(KEY);
		expect(filesContaining(vaultPath, 'my-voyage-key')).toHaveLength(1);
		expect(filesContaining(vaultPath, KEY)).toEqual([]);

		await similarNotes.locator('.checkbox-container').click();
		await expect(tab(page, 'Similar notes')).toHaveCount(0);
		await expect(tab(page, 'All notes')).toHaveAttribute('aria-selected', 'true');
		await expect(panel(page)).toContainText('1 lint issue in 1 note');
		await settings.close();
		await obsidian.screenshot('3-off-again');

		// Past the second a re-lint waits after a change.
		await page.waitForTimeout(2000);
		expect(await page.evaluate(([before, now]) => before === now, [runBefore, await lintRun(page)])).toBe(true);
	});
});

test.describe('with a key already stored', () => {
	test.use({
		launch: {
			vault: 'basic',
			settings: { mainNotesFolder: 'main', similarNotes: true, voyageKeySecret: 'voyage' },
			secrets: { voyage: KEY },
		},
	});

	test('Similar notes finds the key when Compass loads, and again after a reload', async ({ obsidian }) => {
		const { page, vaultPath } = obsidian;
		await obsidian.runCommand('Compass: Toggle panel');
		await tab(page, 'Similar notes').click();
		await expect(panel(page)).toContainText(ON_HOLD);
		expect(filesContaining(vaultPath, KEY)).toEqual([]);

		await obsidian.emulateMobile();
		await obsidian.runCommand('Compass: Toggle panel');
		await tab(page, 'Similar notes').click();
		await expect(panel(page)).toContainText(ON_HOLD);
		await obsidian.screenshot('mobile');
	});

	for (const width of [390, 320]) {
		test(`the panel's tabs fit a phone ${width}px wide`, async ({ obsidian }) => {
			const { page } = obsidian;
			await page.setViewportSize({ width, height: 844 });
			await obsidian.emulateMobile();
			await obsidian.runCommand('Compass: Toggle panel');
			// By keyboard, as a notice can cover it.
			await tab(page, 'Similar notes').press('Enter');
			await expect(panel(page)).toContainText(ON_HOLD);
			await obsidian.screenshot(`phone-${width}`);
			const tabs = page.locator('.compass-lint-tabs');
			await expect(tabs.getByRole('tab')).toHaveCount(3);
			const overflow = () => tabs.evaluate((el) => el.scrollWidth - el.clientWidth);
			expect(await overflow()).toBe(0);

			// Obsidian's text size, which its mobile layout sizes the tabs by.
			const fontSize = () => tabs.getByRole('tab').first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
			const normal = await fontSize();
			await page.evaluate(() => {
				const { app } = window as unknown as { app: { vault: { setConfig(key: string, value: unknown): void }; updateFontSize(): void } };
				app.vault.setConfig('baseFontSize', 24);
				app.updateFontSize();
			});
			await expect.poll(fontSize).toBeGreaterThan(normal);
			expect(await overflow()).toBe(0);
			await obsidian.screenshot(`phone-${width}-large-text`);
		});
	}
});

test.describe('with settings synced from another device', () => {
	test.use({
		launch: {
			vault: 'basic',
			settings: { mainNotesFolder: 'main', similarNotes: true, voyageKeySecret: 'voyage' },
		},
	});

	test('Similar notes needs the key until this device has it too', async ({ obsidian }) => {
		const { page } = obsidian;
		await obsidian.runCommand('Compass: Toggle panel');
		await tab(page, 'Similar notes').click();
		await expect(panel(page)).toHaveText(
			'Similar notes needs your Voyage key. Add it under the name "voyage" in Settings → Compass.',
		);
		await obsidian.screenshot('1-names-key');
		const settings = await obsidian.openSettings('Compass');
		const key = settings.setting('Voyage key');
		await expect(key).toContainText('This device has no key named "voyage". Add yours under that name');
		await key.scrollIntoViewIfNeeded();
		await settings.screenshot('1-names-key-settings');
		// As Settings → Keychain does, without going through Compass's own settings.
		await page.evaluate(
			(key) => (window as unknown as ObsidianWindow).app?.secretStorage.setSecret('voyage', key),
			KEY,
		);
		await expect(panel(page)).toContainText(ON_HOLD);
		await expect(key).not.toContainText('This device has no key');
	});
});
