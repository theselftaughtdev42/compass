import { expect, test } from './support/fixtures';
import { ObsidianWindow } from './support/obsidian';

// main/Archive holds a copy of 1a (same ID as main/1a.md) and 1c. Neither is a main note: each gets only
// "Note in a subfolder", and the copy's ID doesn't make main/1a.md a duplicate.
test.use({
	launch: {
		vault: 'basic',
		settings: { mainNotesFolder: 'main' },
		files: {
			'main/Archive/1a.md': '# Old copy of the first branch\n',
			'main/Archive/1c.md': '---\nprevious: "[[1b]]"\n---\n# Third note\n',
			'main/Archive/diagram.png': '',
		},
	},
});

test('A note in a subfolder of the main notes folder is flagged and not linted, until moved to the top level', async ({
	obsidian,
}) => {
	const { page } = obsidian;
	const panel = page.locator('.compass-lint-panel');
	await obsidian.openNote('main/1b.md');

	await obsidian.runCommand('Compass: Lint all notes');

	await expect(panel).toContainText('3 lint issues in 3 notes');
	await expect(panel).toContainText('Notes in a subfolder');
	await expect(panel).toContainText(
		"Note in a subfolder isn't linted; move it to the top level of the main notes folder to lint it",
	);
	await expect(panel).not.toContainText('Duplicate ID');
	await expect(panel).not.toContainText('diagram');
	await expect(panel.locator('.compass-lint-group')).toHaveCount(3);
	await obsidian.screenshot('1-subfolder-notes-flagged');

	// Move 1c up to the top level, as dragging it in the file explorer would.
	await page.evaluate(async () => {
		const app = (window as unknown as ObsidianWindow).app;
		const file = app?.vault.getFileByPath('main/Archive/1c.md');
		if (app && file) await app.fileManager.renameFile(file, 'main/1c.md');
	});

	// Lint automatically is on: 1c is now a main note, linted like the others, and its previous link is right.
	await expect(panel).toContainText('2 lint issues in 2 notes');
	await expect(panel.locator('.compass-lint-group')).toHaveCount(2);
	await expect(panel).not.toContainText('1c');
	await obsidian.screenshot('2-moved-note-linted');
});
