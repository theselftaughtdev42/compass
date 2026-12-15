/**
 * Downloads and unpacks the Obsidian desktop app for the e2e tests, once per version.
 *
 * Linux only: it fetches the official AppImage from Obsidian's GitHub releases and extracts it into
 * `.obsidian-cache/<version>/`. On another OS, point `OBSIDIAN_PATH` at an installed Obsidian binary.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { chmod, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** The Obsidian version the tests run against. Override with `OBSIDIAN_VERSION`. */
export const DEFAULT_OBSIDIAN_VERSION = '1.15.1';

export const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');
const CACHE_DIR = path.join(REPO_ROOT, '.obsidian-cache');

/** The path of the Obsidian executable to launch, downloading it first if needed. */
export async function obsidianExecutable(): Promise<string> {
	const override = process.env.OBSIDIAN_PATH;
	if (override) return override;
	if (process.platform !== 'linux') {
		throw new Error('The e2e tests download Obsidian only on Linux. Set OBSIDIAN_PATH to your Obsidian binary.');
	}

	const version = process.env.OBSIDIAN_VERSION ?? DEFAULT_OBSIDIAN_VERSION;
	const dir = path.join(CACHE_DIR, version);
	const executable = path.join(dir, 'obsidian');
	if (existsSync(executable)) return executable;

	const arch = process.arch === 'arm64' ? '-arm64' : '';
	const url = `https://github.com/obsidianmd/obsidian-releases/releases/download/v${version}/Obsidian-${version}${arch}.AppImage`;
	console.log(`Downloading Obsidian ${version} from ${url}`);
	const response = await fetch(url);
	if (!response.ok) throw new Error(`Downloading Obsidian failed: HTTP ${response.status} for ${url}`);

	// Extract next to the cache in a scratch folder, then move into place, so an interrupted run
	// never leaves a half-extracted version that looks installed.
	const scratch = path.join(CACHE_DIR, `.extract-${version}-${process.pid}`);
	rmSync(scratch, { recursive: true, force: true });
	mkdirSync(scratch, { recursive: true });
	const appImage = path.join(scratch, 'Obsidian.AppImage');
	await writeFile(appImage, Buffer.from(await response.arrayBuffer()));
	await chmod(appImage, 0o755);
	// --appimage-extract needs no FUSE, so it works in containers and CI.
	execFileSync(appImage, ['--appimage-extract'], { cwd: scratch, stdio: 'ignore' });
	rmSync(dir, { recursive: true, force: true });
	renameSync(path.join(scratch, 'squashfs-root'), dir);
	rmSync(scratch, { recursive: true, force: true });
	return executable;
}
