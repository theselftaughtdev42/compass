import { ObsidianWindow } from './support/obsidian';
import { expect, test } from './support/fixtures';

// Lint automatically off, so the results stay from before the note is deleted.
test.use({ launch: { vault: 'basic', settings: { mainNotesFolder: 'main', autoLint: false } } });

test('This note follows the active note, note links open notes, and a deleted note greys out', async ({
	obsidian,
}) => {
	const { page } = obsidian;
	const panel = page.locator('.compass-lint-panel');
	const activePath = () => page.evaluate(() => (window as unknown as ObsidianWindow).app?.workspace.getActiveFile()?.path);
	const noteLink = (name: string) => panel.locator('a.internal-link', { hasText: new RegExp(`^${name}$`) });
	const thisNote = page.getByRole('tab', { name: 'This note' });
	const allNotes = page.getByRole('tab', { name: 'All notes' });
	// Containers have no system trash, so delete into the vault's .trash folder instead.
	await page.evaluate(() => (window as unknown as ObsidianWindow).app?.vault.setConfig('trashOption', 'local'));

	await obsidian.openNote('Welcome.md');
	await obsidian.runCommand('Compass: Lint all notes');
	await expect(panel).toContainText('1 lint issue in 1 note');

	// The note link in the group header opens the note.
	await noteLink('1b').first().click();
	await expect.poll(activePath).toBe('main/1b.md');

	await thisNote.click();
	await expect(panel.locator('.compass-lint-scope')).toHaveText('1b');
	await expect(panel.locator('.compass-lint-scope a')).toHaveCount(0);
	await expect(panel).toContainText('Missing previous link should link to 1a');
	await obsidian.screenshot('1-this-note-1b');

	// The link in the issue opens the note it names, and This note follows it.
	await noteLink('1a').click();
	await expect.poll(activePath).toBe('main/1a.md');
	await expect(panel.locator('.compass-lint-scope')).toHaveText('1a');
	await expect(panel).toContainText('No lint issues');
	await obsidian.screenshot('2-this-note-1a');

	await obsidian.openNote('Welcome.md');
	await expect(panel).toContainText(`"Welcome" isn't a main note`);

	// Delete 1a: its link in the results greys out and no longer opens anything.
	await allNotes.click();
	await obsidian.openNote('main/1a.md');
	await obsidian.runCommand('Delete current file');
	await page.locator('.modal').getByRole('button', { name: 'Delete' }).click();
	await expect(panel.locator('.compass-lint-missing')).toHaveText('1a');
	await expect(noteLink('1a')).toHaveCount(0);
	await expect(panel).toContainText('Results may be out of date');
	await obsidian.screenshot('3-deleted-note-greyed-out');
});
