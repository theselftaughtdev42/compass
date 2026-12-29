/**
 * The `obsidian` fixture for e2e tests: a running Obsidian with the plugin enabled, plus helpers
 * that act the way a user does (command palette, clicks) and save screenshots as evidence.
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { test as base, expect, Locator, Page } from '@playwright/test';
import { FakeCertificate, FakeVoyage, makeCertificate, startFakeVoyage } from './fake-voyage';
import { REPO_ROOT } from './install-obsidian';
import {
	Capture,
	focusWindow,
	launchObsidian,
	LaunchOptions,
	ObsidianApp,
	ObsidianWindow,
	poll,
	waitForPlugin,
	windows,
} from './obsidian';

/** Where screenshots are saved, so they outlive the run and can be posted on a PR. */
export const SCREENSHOT_DIR = path.join(REPO_ROOT, 'e2e-results', 'screenshots');

export interface Obsidian extends ObsidianApp {
	/** Opens the command palette, types `name` and runs the first match, as a user would. */
	runCommand(name: string): Promise<void>;
	/** Opens a note by its vault path, as a user selecting it in the file explorer would. */
	openNote(notePath: string): Promise<void>;
	/** Saves a screenshot of the window to `e2e-results/screenshots/` and attaches it to the report. */
	screenshot(name: string): Promise<void>;
	/**
	 * Opens **Settings** on the plugin tab named `tab`, as a user would, and returns the window it shows in.
	 * On desktop Obsidian opens Settings in a window of its own.
	 */
	openSettings(tab: string): Promise<SettingsWindow>;
	/** Reloads the vault window, as **Reload app without saving** does, and waits for the plugin again. */
	reload(): Promise<void>;
	/** Switches Obsidian to mobile emulation, which reloads the vault window, and waits for the plugin again. */
	emulateMobile(): Promise<void>;
	/**
	 * Moves the vault window's clock forward, running the timers that come due, so that a test needn't sit out
	 * a long delay. Needs `launch.controlClock`.
	 */
	passTime(seconds: number): Promise<void>;
}

export interface SettingsWindow {
	page: Page;
	/** One setting's row, by its name. */
	setting(name: string): Locator;
	/** Saves a screenshot of the Settings window. */
	screenshot(name: string): Promise<void>;
	/** Closes Settings and gives the vault window focus back. */
	close(): Promise<void>;
}

type Fixtures = { launch: LaunchOptions; voyage: FakeVoyage; obsidian: Obsidian };
type WorkerFixtures = { certificate: FakeCertificate };

export const test = base.extend<Fixtures, WorkerFixtures>({
	// The vault and plugin settings Obsidian starts with. Override per file or describe block:
	// test.use({ launch: { vault: 'basic', settings: {...} } }).
	launch: [{ vault: 'basic' }, { option: true }],
	certificate: [
		// eslint-disable-next-line no-empty-pattern -- Playwright needs the first argument destructured.
		async ({}, use) => {
			await use(makeCertificate());
		},
		{ scope: 'worker' },
	],
	voyage: async ({ certificate }, use) => {
		const voyage = await startFakeVoyage(certificate);
		await use(voyage);
		await voyage.close();
	},
	obsidian: async ({ launch, voyage }, use, testInfo) => {
		const slug = testInfo.titlePath.join(' ').replace(/[^\w-]+/g, '-').toLowerCase();
		const capture: Capture = async (page, name) => {
			mkdirSync(SCREENSHOT_DIR, { recursive: true });
			const file = path.join(SCREENSHOT_DIR, `${slug}--${name}.png`);
			await page.screenshot({ path: file });
			await testInfo.attach(name, { path: file, contentType: 'image/png' });
		};

		const app = await launchObsidian(launch, voyage.launchArgs, capture);
		const { page } = app;
		try {
			await use({
				...app,
				runCommand: (name) => runCommand(page, name),
				openNote: async (notePath) => {
					await page.evaluate((p) => (window as unknown as ObsidianWindow).app?.workspace.openLinkText(p, '', false), notePath);
				},
				screenshot: (name) => capture(page, name),
				openSettings: (tab) => openSettings(page, tab, capture),
				reload: async () => {
					await page.reload();
					await waitForPlugin(page, 30_000);
				},
				emulateMobile: () => emulateMobile(page),
				passTime: async (seconds) => {
					if (!launch.controlClock) throw new Error('passTime needs launch.controlClock');
					// A second at a time, with a real pause, so that file work and requests a timer starts can finish
					// and set the next timer, as they would have.
					for (let passed = 0; passed < seconds; passed++) {
						await page.clock.runFor(1000);
						await page.waitForTimeout(20);
					}
				},
			});
		} finally {
			if (testInfo.status !== testInfo.expectedStatus) await capture(page, 'failure').catch(() => undefined);
			await app.close();
		}
	},
});

async function runCommand(page: Page, name: string): Promise<void> {
	await page.bringToFront();
	await page.keyboard.press('ControlOrMeta+p');
	const prompt = page.locator('.prompt-input');
	await expect(prompt).toBeVisible();
	await prompt.fill(name);
	await expect(page.locator('.suggestion-item').first()).toContainText(name.split(':').pop()!.trim());
	await page.keyboard.press('Enter');
	await expect(prompt).toBeHidden();
}

async function openSettings(main: Page, tab: string, capture: Capture): Promise<SettingsWindow> {
	const browser = main.context().browser();
	if (!browser) throw new Error('not connected to Obsidian');
	const before = new Set(windows(browser));
	await focusWindow(main, 10_000);
	await main.keyboard.press('ControlOrMeta+,');
	const page = await poll(() => windows(browser).find((p) => !before.has(p)), 10_000);
	if (!page) throw new Error('Settings did not open in a window of its own');
	await page.locator('.vertical-tab-nav-item', { hasText: tab }).click();
	const content = page.locator('.vertical-tab-content');
	const settingName = (name: string) =>
		page.locator('.setting-item-name', { hasText: new RegExp(`^${escapeRegExp(name)}$`) });
	return {
		page,
		setting: (name) => content.locator('.setting-item').filter({ has: settingName(name) }),
		screenshot: (name) => capture(page, name),
		close: async () => {
			await page.close();
			await focusWindow(main, 10_000);
		},
	};
}

async function emulateMobile(page: Page): Promise<void> {
	const reloaded = page.waitForEvent('load');
	// It reloads the window, which may end this evaluate before it returns.
	await page.evaluate(() => (window as unknown as ObsidianWindow).app?.emulateMobile(true)).catch(() => undefined);
	await reloaded;
	await waitForPlugin(page, 30_000);
	await expect(page.locator('body')).toHaveClass(/\bis-mobile\b/);
}

function escapeRegExp(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export { expect };
