import type { App } from 'obsidian';
import type { LintState } from '../../src/lint/lint-store';
import { expect, test } from './support/fixtures';

type VaultWindow = Window & {
	app: App & {
		metadataCache: { workQueue: { queue(task: () => Promise<void>): unknown } };
		plugins: { plugins: { compass: { lintStore: { state: LintState } } } };
	};
};

const INDEX_DELAY_MS = 4000;

test.use({
	launch: { vault: 'basic', settings: { mainNotesFolder: 'main' }, files: { 'Inbox/Idea.md': '# Idea\n' } },
});

test('lint results stay pending when a note is written, then moved into the main notes folder before it is re-indexed', async ({
	obsidian,
}) => {
	const { page } = obsidian;
	const state = () => page.evaluate(() => (window as unknown as VaultWindow).app.plugins.plugins.compass.lintStore.state);
	await expect.poll(state).toBe('has-issues');

	// The state has no UI yet, and Obsidian usually indexes too fast to see the gap, so hold up its indexing queue.
	const indexedBeforeCheck = await page.evaluate(async (delay) => {
		const { app } = window as unknown as VaultWindow;
		const { metadataCache, vault } = app;
		metadataCache.workQueue.queue(() => new Promise((resolve) => window.setTimeout(resolve, delay)));
		let indexed = false;
		metadataCache.on('changed', () => (indexed = true));
		const note = vault.getFileByPath('Inbox/Idea.md')!;
		await vault.modify(note, '---\nprevious: "[[1a]]"\n---\n# Idea\n');
		await vault.rename(note, 'main/1a1 Idea.md');
		// Past the re-lint the move causes, before the re-index.
		await new Promise((resolve) => window.setTimeout(resolve, 2500));
		return indexed;
	}, INDEX_DELAY_MS);
	expect(indexedBeforeCheck).toBe(false);
	expect(await state()).toBe('pending');

	await expect.poll(state, { timeout: 15_000 }).toBe('has-issues');
	await obsidian.screenshot('after-re-index');
});
