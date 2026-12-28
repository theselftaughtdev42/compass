/** Turns on the Git hooks in .githooks. Run by `pnpm install`, which it never fails. */
import { execSync } from 'node:child_process';
import { existsSync, readdirSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = realpathSync.native(fileURLToPath(new URL('..', import.meta.url)));
const git = (args) => execSync(`git ${args}`, { cwd: root, encoding: 'utf8', stdio: 'pipe' }).trim();

/** The contributor's own hooks in Git's default directory, which core.hooksPath would turn off. */
function existingHooks() {
	const dir = resolve(root, git('rev-parse --git-path hooks'));
	return existsSync(dir) ? readdirSync(dir).filter((name) => !name.endsWith('.sample')) : [];
}

function install() {
	// Compass can also be a plain folder inside another repository, whose config is not ours to change.
	if (realpathSync.native(git('rev-parse --show-toplevel')) !== root) return;

	let current = '';
	try {
		current = git('config --get core.hooksPath');
	} catch {
		// Not set.
	}
	if (current === '.githooks') return;
	if (current !== '') {
		console.log(`Git hooks not turned on: core.hooksPath is already "${current}".`);
		return;
	}
	const existing = existingHooks();
	if (existing.length > 0) {
		console.log(`Git hooks not turned on: you already have your own (${existing.join(', ')}).`);
		return;
	}
	git('config --local core.hooksPath .githooks');
}

try {
	install();
} catch {
	// Not a Git checkout, such as the copy the e2e container works on, or there is no Git.
}
