import { Page } from '@playwright/test';
import { expect, test } from './support/fixtures';

test.use({ launch: { vault: 'basic', settings: { mainNotesFolder: 'main' } } });

const compassPanel = (page: Page) => page.locator('.workspace-leaf-content[data-type="compass"]');
const compassRibbonIcon = (page: Page) => page.locator('.side-dock-ribbon-action[aria-label="Toggle Compass panel"]');

test('Toggle panel, the ribbon icon and the status bar item open and close the panel on desktop', async ({
	obsidian,
}) => {
	const { page } = obsidian;
	const panel = compassPanel(page);
	const ribbonIcon = compassRibbonIcon(page);
	await expect(panel).toBeHidden();

	await obsidian.runCommand('Compass: Toggle panel');
	await expect(panel).toBeVisible();
	await obsidian.screenshot('1-opened-by-command');
	await obsidian.runCommand('Compass: Toggle panel');
	await expect(panel).toBeHidden();

	await ribbonIcon.click();
	await expect(panel).toBeVisible();
	await ribbonIcon.click();
	await expect(panel).toBeHidden();

	// The status bar item only opens the panel, on All notes.
	const statusItem = page.locator('.compass-status-bar');
	await expect(statusItem).toHaveText('1 issue');
	await statusItem.click();
	await expect(panel).toBeVisible();
	await expect(panel.getByRole('tab', { name: 'All notes' })).toHaveAttribute('aria-selected', 'true');
	await obsidian.screenshot('2-opened-by-status-bar');
	await statusItem.click();
	await expect(panel).toBeVisible();
});

test('Toggle panel and the ribbon icon open and close the panel on mobile', async ({ obsidian }) => {
	const { page } = obsidian;
	await obsidian.emulateMobile();
	const panel = compassPanel(page);
	await expect(panel).toBeHidden();
	// Mobile has no status bar, so Compass adds no item there.
	await expect(page.locator('.compass-status-bar')).toHaveCount(0);

	await obsidian.runCommand('Compass: Toggle panel');
	await expect(panel).toBeVisible();
	await expect(panel).toContainText('1 lint issue in 1 note');
	await obsidian.screenshot('1-opened-by-command');
	await obsidian.runCommand('Compass: Toggle panel');
	await expect(panel).toBeHidden();
	const rightSidebar = page.locator('.workspace-drawer.mod-right');
	await expect(rightSidebar).toHaveCount(1);
	await expect(rightSidebar).toBeHidden();
	await obsidian.screenshot('2-closed-by-command');

	// On mobile the ribbon is in the left sidebar, which the left sidebar button opens. Only one
	// sidebar shows at a time, so the ribbon icon opens the panel but can't be reached to close it.
	await page.locator('div.sidebar-toggle-button.mod-left').click();
	await compassRibbonIcon(page).click();
	await expect(panel).toBeVisible();
	await obsidian.screenshot('3-opened-by-ribbon');
	await obsidian.runCommand('Compass: Toggle panel');
	await expect(panel).toBeHidden();
});
