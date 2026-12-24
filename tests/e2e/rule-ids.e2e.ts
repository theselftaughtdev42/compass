import { expect, test } from './support/fixtures';

// main/1b.md has no previous link, main/1c.md links to the wrong note, and main/Archive/1d.md sits in a subfolder.
// The Compass panel shows each issue's rule ID: Compass's previous link rules are C rules, the standard's are N rules.
test.use({
	launch: {
		vault: 'basic',
		settings: { mainNotesFolder: 'main' },
		files: {
			'main/1c.md': '---\nprevious: "[[1a]]"\n---\n# Third note\n',
			'main/Archive/1d.md': '# Old note\n',
		},
	},
});

test('The Compass panel shows previous link issues under C rule IDs and a note in a subfolder under N5', async ({
	obsidian,
}) => {
	const { page } = obsidian;
	const panel = page.locator('.compass-lint-panel');
	const issue = (name: string) => panel.locator('.compass-lint-issue', { hasText: name });
	await obsidian.openNote('main/1b.md');

	await obsidian.runCommand('Compass: Show lint issues for all notes');

	await expect(panel).toContainText('3 lint issues in 3 notes');
	await expect(issue('Missing previous link').locator('.compass-lint-rule')).toHaveText('C2');
	await expect(issue('Previous link mismatch').locator('.compass-lint-rule')).toHaveText('C3');
	await expect(issue('Note in a subfolder').locator('.compass-lint-rule')).toHaveText('N5');
	await obsidian.screenshot('rule-ids');
});
