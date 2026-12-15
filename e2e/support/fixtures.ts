/**
 * The `obsidian` fixture for e2e tests: a running Obsidian with the plugin enabled, plus helpers
 * that act the way a user does (command palette, clicks) and save screenshots as evidence.
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { test as base, expect, Page } from '@playwright/test';
import { REPO_ROOT } from './install-obsidian';
import { launchObsidian, LaunchOptions, ObsidianApp } from './obsidian';

/** Where screenshots are saved, so they outlive the run and can be posted on a PR. */
export const SCREENSHOT_DIR = path.join(REPO_ROOT, 'e2e-results', 'screenshots');

export interface Obsidian extends ObsidianApp {
	/** Opens the command palette, types `name` and runs the first match, as a user would. */
	runCommand(name: string): Promise<void>;
	/** Opens a note by its vault path, as a user selecting it in the file explorer would. */
	openNote(notePath: string): Promise<void>;
	/** Saves a screenshot of the window to `e2e-results/screenshots/` and attaches it to the report. */
	screenshot(name: string): Promise<string>;
}

type Fixtures = { vault: LaunchOptions; obsidian: Obsidian };

export const test = base.extend<Fixtures>({
	// Override per file or describe block: test.use({ vault: { vault: 'basic', settings: {...} } }).
	vault: [{ vault: 'basic' }, { option: true }],
	obsidian: async ({ vault }, use, testInfo) => {
		const app = await launchObsidian(vault);
		const { page } = app;
		const slug = testInfo.titlePath.slice(1).join(' ').replace(/[^\w-]+/g, '-').toLowerCase();
		try {
			await use({
				...app,
				runCommand: (name) => runCommand(page, name),
				openNote: async (notePath) => {
					await page.evaluate((p) => {
						const app = (window as unknown as { app: ObsidianWorkspace }).app;
						return app.workspace.openLinkText(p, '', false);
					}, notePath);
				},
				screenshot: async (name) => {
					mkdirSync(SCREENSHOT_DIR, { recursive: true });
					const file = path.join(SCREENSHOT_DIR, `${slug}--${name}.png`);
					await page.screenshot({ path: file });
					await testInfo.attach(name, { path: file, contentType: 'image/png' });
					return file;
				},
			});
		} finally {
			if (testInfo.status !== testInfo.expectedStatus) {
				mkdirSync(SCREENSHOT_DIR, { recursive: true });
				const file = path.join(SCREENSHOT_DIR, `${slug}--failure.png`);
				await page.screenshot({ path: file }).catch(() => undefined);
				await testInfo.attach('failure', { path: file, contentType: 'image/png' }).catch(() => undefined);
			}
			await app.close();
		}
	},
});

interface ObsidianWorkspace {
	workspace: { openLinkText(link: string, source: string, newLeaf: boolean): Promise<void> };
}

async function runCommand(page: Page, name: string): Promise<void> {
	await page.bringToFront();
	await page.keyboard.press('Control+p');
	const prompt = page.locator('.prompt-input');
	await expect(prompt).toBeVisible();
	await prompt.fill(name);
	await expect(page.locator('.suggestion-item').first()).toContainText(name.split(':').pop()!.trim());
	await page.keyboard.press('Enter');
	await expect(prompt).toBeHidden();
}

export { expect };
