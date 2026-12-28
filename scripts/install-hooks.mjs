/** Turns on the Git hooks in .githooks. Run by `pnpm install`, which it never fails. */
import { execSync } from 'node:child_process';

const git = (args) => execSync(`git ${args}`, { encoding: 'utf8', stdio: 'pipe' }).trim();

try {
	git('rev-parse --git-dir');
	let current = '';
	try {
		current = git('config --get core.hooksPath');
	} catch {
		// Not set.
	}
	if (current === '') git('config --local core.hooksPath .githooks');
	else if (current !== '.githooks') console.log(`Git hooks not turned on: core.hooksPath is already "${current}".`);
} catch {
	// Not a Git checkout, such as the copy the e2e container works on, or there is no Git.
}
