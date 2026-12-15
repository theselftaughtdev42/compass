/**
 * The `obsidian` fixture for e2e tests: a running Obsidian with the plugin enabled, plus helpers
 * that act the way a user does (command palette, clicks) and save screenshots as evidence.
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { test as base, expect, Page } from '@playwright/test';
import { REPO_ROOT } from './install-obsidian';
import { Capture, launchObsidian, LaunchOptions, ObsidianApp, ObsidianWindow } from './obsidian';

/** Where screenshots are saved, so they outlive the run and can be posted on a PR. */
export const SCREENSHOT_DIR = path.join(REPO_ROOT, 'e2e-results', 'screenshots');

export interface Obsidian extends ObsidianApp {
	/** Opens the command palette, types `name` and runs the first match, as a user would. */
	runCommand(name: string): Promise<void>;
	/** Opens a note by its vault path, as a user selecting it in the file explorer would. */
	openNote(notePath: string): Promise<void>;
	/** Saves a screenshot of the window to `e2e-results/screenshots/` and attaches it to the report. */
	screenshot(name: string): Promise<void>;
}

type Fixtures = { launch: LaunchOptions; obsidian: Obsidian };

export const test = base.extend<Fixtures>({
	// The vault and plugin settings Obsidian starts with. Override per file or describe block:
	// test.use({ launch: { vault: 'basic', settings: {...} } }).
	launch: [{ vault: 'basic' }, { option: true }],
	obsidian: async ({ launch }, use, testInfo) => {
		const slug = testInfo.titlePath.join(' ').replace(/[^\w-]+/g, '-').toLowerCase();
		const capture: Capture = async (page, name) => {
			mkdirSync(SCREENSHOT_DIR, { recursive: true });
			const file = path.join(SCREENSHOT_DIR, `${slug}--${name}.png`);
			await page.screenshot({ path: file });
			await testInfo.attach(name, { path: file, contentType: 'image/png' });
		};

		const app = await launchObsidian(launch, capture);
		const { page } = app;
		try {
			await use({
				...app,
				runCommand: (name) => runCommand(page, name),
				openNote: async (notePath) => {
					await page.evaluate((p) => (window as unknown as ObsidianWindow).app?.workspace.openLinkText(p, '', false), notePath);
				},
				screenshot: (name) => capture(page, name),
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

export { expect };
