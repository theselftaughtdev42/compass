import { expect, test } from './support/fixtures';

type CountingWindow = Window & { compassPanelRedraws?: number };

test.use({ launch: { vault: 'basic', settings: { mainNotesFolder: 'main' } } });

test('the panel redraws once after an edit, when the new results are ready', async ({ obsidian }) => {
	const { page } = obsidian;
	await obsidian.openNote('main/1b.md');
	await obsidian.runCommand('Compass: Show lint issues for all notes');
	const panel = page.locator('.compass-lint-panel');
	await expect(panel).toContainText('1 lint issue in 1 note');

	// Every redraw replaces the panel element.
	await page.evaluate(() => {
		const counting = window as CountingWindow;
		counting.compassPanelRedraws = 0;
		new MutationObserver((mutations) => {
			for (const node of mutations.flatMap((mutation) => Array.from<Node>(mutation.addedNodes))) {
				if (node instanceof HTMLElement && node.matches('.compass-lint-panel')) counting.compassPanelRedraws!++;
			}
		}).observe(document.body, { subtree: true, childList: true });
	});
	await page.locator('.mod-root .cm-content').click();
	await page.keyboard.press('ControlOrMeta+a');
	await page.keyboard.insertText('---\nprevious: "[[1a]]"\n---\n# Linked\n');
	await expect(panel).toContainText('No lint issues');
	// Long enough for any second lint of the same edit.
	await page.waitForTimeout(3000);
	await obsidian.screenshot('after-edit');

	expect(await page.evaluate(() => (window as CountingWindow).compassPanelRedraws)).toBe(1);
});
