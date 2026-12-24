import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ObsidianWindow } from './support/obsidian';
import { expect, test } from './support/fixtures';

// The basic vault's main notes: 1, 1a and 1b. Title heading on, so new notes get a heading.
test.use({ launch: { vault: 'basic', settings: { mainNotesFolder: 'main', titleHeading: 'required' } } });

test('New next note, New branch and New chain create notes from the file explorer and the command palette', async ({
	obsidian,
}) => {
	const { page } = obsidian;
	const activePath = () => page.evaluate(() => (window as unknown as ObsidianWindow).app?.workspace.getActiveFile()?.path);
	const read = (file: string) => readFileSync(path.join(obsidian.vaultPath, file), 'utf8');
	const menuItem = (name: string) => page.locator('.menu .menu-item', { hasText: name });
	const modal = page.locator('.modal').filter({ has: page.locator('.compass-new-note') });
	const rightClick = async (vaultPath: string) => {
		await page.locator(`.nav-file-title[data-path="${vaultPath}"]`).click({ button: 'right' });
		await expect(page.locator('.menu')).toBeVisible();
	};

	// Obsidian sometimes drops an Escape sent the moment a menu opens: press it until the menu closes.
	const closeMenu = () =>
		expect(async () => {
			await page.keyboard.press('Escape');
			await expect(page.locator('.menu')).toBeHidden({ timeout: 1000 });
		}).toPass();

	await page.locator('.nav-folder-title[data-path="main"]').click();

	// 1a already has a next note, so it can only branch.
	await rightClick('main/1a.md');
	await expect(menuItem('New next note')).toHaveClass(/is-disabled/);
	await expect(menuItem('New next note')).toContainText('New next note — 1b already exists');
	await expect(menuItem('New branch')).not.toHaveClass(/is-disabled/);
	await expect(menuItem('New next note').locator('.compass-menu-separator')).toBeHidden();
	await obsidian.screenshot('1-menu-on-1a');
	await closeMenu();

	// 1b is a last note: it can't branch yet, and its next note is 1c.
	await rightClick('main/1b.md');
	await expect(menuItem('New branch')).toHaveClass(/is-disabled/);
	await expect(menuItem('New branch')).toContainText('No next note yet: add a next note instead');
	await obsidian.screenshot('2-menu-on-1b');
	await menuItem('New next note').click();
	await expect(modal).toContainText('ID: 1c');
	await page.keyboard.insertText('  Third note ');
	await obsidian.screenshot('3-title-modal');
	await page.keyboard.press('Enter');
	await expect.poll(activePath).toBe('main/1c-Third note.md');
	expect(read('main/1c-Third note.md')).toBe('---\nprevious: "[[1b]]"\n---\n# Third note\n');
	await obsidian.screenshot('4-new-next-note-open');

	// From the command palette, New branch acts on the active note.
	await obsidian.openNote('main/1a.md');
	// Let the note take focus first, or it can steal the palette's Enter.
	await expect.poll(activePath).toBe('main/1a.md');
	await obsidian.runCommand('Compass: New branch');
	await expect(modal).toContainText('ID: 1a1');
	await page.keyboard.press('Enter');
	await expect.poll(activePath).toBe('main/1a1.md');
	expect(read('main/1a1.md')).toBe('---\nprevious: "[[1a]]"\n---\n');

	// New chain from the main notes folder's menu; a title that makes a bad filename keeps the modal open.
	await page.locator('.nav-folder-title[data-path="main"]').click({ button: 'right' });
	await menuItem('New chain').click();
	await expect(modal).toContainText('ID: 2a');
	await page.keyboard.insertText('Why/how');
	await page.keyboard.press('Enter');
	await expect(modal.locator('.compass-new-note-error')).toContainText("can't contain");
	await obsidian.screenshot('5-invalid-title');
	await page.keyboard.press('ControlOrMeta+a');
	await page.keyboard.insertText('Why.');
	await page.keyboard.press('Enter');
	await expect(modal.locator('.compass-new-note-error')).toHaveText("A title can't end with a dot");
	await page.keyboard.press('ControlOrMeta+a');
	await page.keyboard.insertText('x'.repeat(250));
	await page.keyboard.press('Enter');
	await expect(modal.locator('.compass-new-note-error')).toHaveText(
		'This title is too long for a filename: shorten it',
	);
	await page.keyboard.press('ControlOrMeta+a');
	await page.keyboard.insertText('Why and how');
	await page.keyboard.press('Enter');
	await expect.poll(activePath).toBe('main/2a-Why and how.md');
	expect(read('main/2a-Why and how.md')).toBe('# Why and how\n');
	await obsidian.screenshot('6-new-chain-open');

	// Files outside the main notes folder get no Compass items.
	await rightClick('Welcome.md');
	await expect(menuItem('New next note')).toHaveCount(0);
	await closeMenu();

	// The palette says why a command doesn't apply.
	await obsidian.openNote('main/1b.md');
	// Let the note take focus first, or it can steal the palette's Enter.
	await expect.poll(activePath).toBe('main/1b.md');
	await obsidian.runCommand('Compass: New next note');
	await expect(page.locator('.notice')).toContainText('1c already exists');
	await obsidian.screenshot('7-palette-notice');
});

test.describe('with no IDs in the main notes folder', () => {
	test.use({
		launch: {
			vault: 'basic',
			settings: { mainNotesFolder: 'Zettels' },
			files: { 'Zettels/Unsorted.md': '# Unsorted\n' },
		},
	});

	test('New chain starts chain 0, and its next note links back to it', async ({ obsidian }) => {
		const { page } = obsidian;
		const activePath = () => page.evaluate(() => (window as unknown as ObsidianWindow).app?.workspace.getActiveFile()?.path);
		const read = (file: string) => readFileSync(path.join(obsidian.vaultPath, file), 'utf8');
		const modal = page.locator('.modal').filter({ has: page.locator('.compass-new-note') });

		await obsidian.runCommand('Compass: New chain');
		await expect(modal).toContainText('ID: 0a');
		await obsidian.screenshot('1-first-chain-is-0');
		await page.keyboard.press('Enter');
		await expect.poll(activePath).toBe('Zettels/0a.md');
		expect(read('Zettels/0a.md')).toBe('');

		await obsidian.runCommand('Compass: New next note');
		await expect(modal).toContainText('ID: 0b');
		await page.keyboard.press('Enter');
		await expect.poll(activePath).toBe('Zettels/0b.md');
		expect(read('Zettels/0b.md')).toBe('---\nprevious: "[[0a]]"\n---\n');

		await obsidian.runCommand('Compass: New chain');
		await expect(modal).toContainText('ID: 1a');
	});
});

test.describe('with the largest root in use', () => {
	test.use({
		launch: {
			vault: 'basic',
			settings: { mainNotesFolder: 'main' },
			files: { 'main/999999999999999.md': '# Largest root\n' },
		},
	});

	test('New chain is refused in the menu and the palette, and makes no note', async ({ obsidian }) => {
		const { page } = obsidian;
		const reason = '999999999999999 is the largest root, so no chain can come after it';
		const notes = () => readdirSync(path.join(obsidian.vaultPath, 'main')).sort();
		const before = notes();
		const newChain = page.locator('.menu .menu-item', { hasText: 'New chain' });

		await page.locator('.nav-folder-title[data-path="main"]').click({ button: 'right' });
		await expect(newChain).toHaveClass(/is-disabled/);
		await expect(newChain).toContainText(`New chain — ${reason}`);
		await obsidian.screenshot('1-new-chain-disabled');
		await newChain.click({ force: true });
		await expect(page.locator('.compass-new-note')).toBeHidden();

		await expect(async () => {
			await page.keyboard.press('Escape');
			await expect(page.locator('.menu')).toBeHidden({ timeout: 1000 });
		}).toPass();
		await obsidian.runCommand('Compass: New chain');
		await expect(page.locator('.notice', { hasText: reason })).toBeVisible();
		await obsidian.screenshot('2-new-chain-notice');
		await expect(page.locator('.compass-new-note')).toBeHidden();
		expect(notes()).toEqual(before);
	});
});
