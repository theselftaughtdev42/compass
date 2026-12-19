import { obsidianExecutable } from './install-obsidian';

/**
 * Downloads Obsidian before any test starts, so the first run's download doesn't count against a
 * test's timeout or its startup deadline.
 */
export default async function globalSetup(): Promise<void> {
	await obsidianExecutable();
}
