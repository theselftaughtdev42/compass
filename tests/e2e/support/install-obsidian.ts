/**
 * Downloads and unpacks the Obsidian desktop app for the e2e tests, once per version.
 *
 * Linux only: it fetches the official AppImage from Obsidian's GitHub releases and extracts it into
 * `.obsidian-cache/<version>-<arch>/`. On another OS, point `OBSIDIAN_PATH` at an installed Obsidian binary.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { chmod, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** The Obsidian version the tests run against. Override with `OBSIDIAN_VERSION`. */
export const DEFAULT_OBSIDIAN_VERSION = '1.15.1';

/**
 * The SHA-256 of each AppImage the tests may run, checked before it is executed. Take a new one from
 * the release's asset digest: `gh api repos/obsidianmd/obsidian-releases/releases/tags/v<version>`.
 * For a version not listed here, set `OBSIDIAN_SHA256`.
 */
const APPIMAGE_SHA256: Record<string, string> = {
	'Obsidian-1.15.1.AppImage': '515ff49bb263d08841069adc46002dae94562e5041fb7762b3a1dcb7be10a51a',
	'Obsidian-1.15.1-arm64.AppImage': '2a0c0cae8329c708035c8aff905ba6bdec4153be300657cccb5a94ff0bbba898',
};

export const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..', '..');
const CACHE_DIR = path.join(REPO_ROOT, '.obsidian-cache');

/** The path of the Obsidian executable to launch, downloading it first if needed. */
export async function obsidianExecutable(): Promise<string> {
	const override = process.env.OBSIDIAN_PATH;
	if (override) return override;
	if (process.platform !== 'linux') {
		throw new Error('The e2e tests download Obsidian only on Linux. Set OBSIDIAN_PATH to your Obsidian binary.');
	}

	const version = process.env.OBSIDIAN_VERSION ?? DEFAULT_OBSIDIAN_VERSION;
	// One folder per architecture, so a cache shared across platforms never runs the other's binary.
	const dir = path.join(CACHE_DIR, `${version}-${process.arch}`);
	const executable = path.join(dir, 'obsidian');
	if (existsSync(executable)) return executable;

	const arch = process.arch === 'arm64' ? '-arm64' : '';
	const fileName = `Obsidian-${version}${arch}.AppImage`;
	const expectedSha256 = process.env.OBSIDIAN_SHA256 ?? APPIMAGE_SHA256[fileName];
	if (!expectedSha256) {
		throw new Error(`No SHA-256 is pinned for ${fileName}: add it to APPIMAGE_SHA256 or set OBSIDIAN_SHA256.`);
	}
	const url = `https://github.com/obsidianmd/obsidian-releases/releases/download/v${version}/${fileName}`;
	console.log(`Downloading Obsidian ${version} from ${url}`);
	const response = await fetch(url);
	if (!response.ok) throw new Error(`Downloading Obsidian failed: HTTP ${response.status} for ${url}`);
	const bytes = Buffer.from(await response.arrayBuffer());
	const sha256 = createHash('sha256').update(bytes).digest('hex');
	if (sha256 !== expectedSha256.toLowerCase()) {
		throw new Error(`${fileName} has SHA-256 ${sha256}, expected ${expectedSha256}: not running it.`);
	}

	// Extract next to the cache in a scratch folder, then move into place, so an interrupted run
	// never leaves a half-extracted version that looks installed.
	const scratch = path.join(CACHE_DIR, `.extract-${version}-${process.arch}-${process.pid}`);
	rmSync(scratch, { recursive: true, force: true });
	mkdirSync(scratch, { recursive: true });
	try {
		const appImage = path.join(scratch, 'Obsidian.AppImage');
		await writeFile(appImage, bytes);
		await chmod(appImage, 0o755);
		// --appimage-extract needs no FUSE, so it works in containers and CI.
		const extract = spawnSync(appImage, ['--appimage-extract'], { cwd: scratch, stdio: ['ignore', 'ignore', 'pipe'] });
		if (extract.status !== 0) {
			const stderr = extract.stderr?.toString().trim() || String(extract.error);
			const hint = stderr.includes('libz.so') ? '\nThe AppImage needs libz.so: apt-get install zlib1g-dev.' : '';
			throw new Error(`Extracting ${fileName} failed: ${stderr}${hint}`);
		}
		rmSync(dir, { recursive: true, force: true });
		renameSync(path.join(scratch, 'squashfs-root'), dir);
	} finally {
		rmSync(scratch, { recursive: true, force: true });
	}
	return executable;
}
