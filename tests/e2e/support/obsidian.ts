/**
 * Launches a real Obsidian on a throwaway copy of a test vault, with this repo's plugin build
 * installed and enabled, and connects Playwright to it over the Chrome DevTools Protocol.
 */
import { ChildProcess, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Browser, chromium, Page } from '@playwright/test';
import { obsidianExecutable, REPO_ROOT } from './install-obsidian';

const PLUGIN_ID = 'compass';
const PLUGIN_FILES = ['main.js', 'manifest.json', 'styles.css'];
/**
 * How long all of startup may take, together. It must stay well under the test timeout: if Playwright
 * times out a test while the fixture is still starting, close() never runs and Obsidian's detached
 * process group outlives the run.
 */
const STARTUP_TIMEOUT_MS = 60_000;

/** The time left before a shared deadline, never 0 (which Playwright reads as "no timeout"). */
type Remaining = () => number;

export interface LaunchOptions {
	/** A folder under `tests/e2e/vaults/` to copy. */
	vault: string;
	/** The plugin's settings, written to its `data.json` before Obsidian starts. */
	settings?: Record<string, unknown>;
	/** More files to write into the vault copy, by vault path, for content too big or repetitive to commit. */
	files?: Record<string, string>;
	/** Secrets to put in Obsidian's secret storage before plugins load, by name (lowercase letters, numbers and dashes). */
	secrets?: Record<string, string>;
	/** Runs in the vault window before plugins load, for example to start recording what Compass shows. */
	beforePlugins?: (page: Page) => Promise<void>;
	/** Lets the test move the vault window's clock forward with `passTime`. Until it does, time passes as usual. */
	controlClock?: boolean;
}

export interface ObsidianApp {
	/** The vault window. `window.app` in it is Obsidian's `App`. */
	page: Page;
	/** Where the copy of the vault lives on disk for this run. */
	vaultPath: string;
	close(): Promise<void>;
}

/** An Obsidian window, with the undocumented parts of it that the harness uses. */
export type ObsidianWindow = Window & {
	activeWindow: Window;
	app?: {
		workspace: {
			layoutReady: boolean;
			openLinkText(link: string, source: string, newLeaf: boolean): Promise<void>;
			getActiveFile(): { path: string } | null;
		};
		plugins: { plugins: Record<string, unknown> };
		secretStorage: { setSecret(id: string, secret: string): void; getSecret(id: string): string | null };
		vault: { setConfig(key: string, value: unknown): void; getFileByPath(path: string): object | null };
		fileManager: {
			renameFile(file: object, newPath: string): Promise<void>;
			/** Not in Obsidian's public API: updates links once `renameFile` has moved a file. */
			updateAllLinks(...args: unknown[]): Promise<void>;
		};
		/** Turns mobile emulation on or off, and reloads the window. */
		emulateMobile(on: boolean): void;
		isMobile: boolean;
	};
};

/** Saves a screenshot of a window under `name`, as evidence. */
export type Capture = (page: Page, name: string) => Promise<void>;

/**
 * Starts Obsidian, with `args` added to its command line, on a fresh copy of the vault and waits until the plugin has loaded. If it doesn't
 * start, `capture` saves a `startup-failure` screenshot before everything is cleaned up.
 */
export async function launchObsidian(options: LaunchOptions, args: string[], capture: Capture): Promise<ObsidianApp> {
	const executable = await obsidianExecutable();
	if (!existsSync(path.join(REPO_ROOT, 'main.js'))) throw new Error('main.js is missing: run `pnpm run build` first.');
	const deadline = Date.now() + STARTUP_TIMEOUT_MS;
	const remaining: Remaining = () => Math.max(1, deadline - Date.now());
	const display = await startDisplay(remaining);

	let root: string | undefined;
	let obsidian: ChildProcess | undefined;
	let browser: Browser | undefined;
	let page: Page | undefined;
	const logs: string[] = [];
	const close = async () => {
		await browser?.close().catch(() => undefined);
		if (obsidian) await killAndWait(obsidian, killGroup(obsidian));
		await display.stop();
		if (root) rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
	};

	try {
		root = mkdtempSync(path.join(os.tmpdir(), 'compass-e2e-'));
		const vaultPath = path.join(root, 'vault');
		const configHome = path.join(root, 'config');
		prepareVault(options, vaultPath);
		prepareConfig(configHome, vaultPath);

		obsidian = spawn(
			executable,
			[
				'--no-sandbox',
				'--disable-gpu',
				'--disable-dev-shm-usage',
				'--remote-debugging-port=0',
				`--user-data-dir=${path.join(configHome, 'obsidian')}`,
				...args,
			],
			{
				env: { ...process.env, ...display.env, HOME: root, XDG_CONFIG_HOME: configHome },
				stdio: ['ignore', 'pipe', 'pipe'],
				// Its own process group, so close() can kill its renderer and GPU processes with it.
				detached: process.platform !== 'win32',
			},
		);
		obsidian.stdout?.on('data', (d: Buffer) => logs.push(d.toString()));

		const endpoint = await devtoolsEndpoint(obsidian, logs, remaining);
		browser = await chromium.connectOverCDP(endpoint);
		page = await vaultWindow(browser, remaining);
		// A vault opened for the first time asks whether to trust its plugins: answer as a user would.
		const trust = page.getByRole('button', { name: 'Trust author and enable plugins' });
		await trust.waitFor({ timeout: remaining() });
		await seedSecrets(page, options.secrets ?? {});
		// Before plugins load, so that every timer they set is on this clock.
		if (options.controlClock) await page.clock.install();
		await options.beforePlugins?.(page);
		await trust.click({ timeout: remaining() });
		await waitForPlugin(page, remaining());
		await closeOtherWindows(browser, page, remaining);
		return { page, vaultPath, close };
	} catch (error) {
		if (page) await capture(page, 'startup-failure').catch(() => undefined);
		await close();
		throw new Error(`Obsidian did not start: ${String(error)}\n--- Obsidian output ---\n${logs.join('')}`);
	}
}

/** Waits until the vault window's layout is ready and the plugin has loaded, after startup or a reload. */
export async function waitForPlugin(page: Page, timeout: number): Promise<void> {
	await page.waitForFunction(
		(id) => {
			const { app } = window as unknown as ObsidianWindow;
			return !!app?.workspace?.layoutReady && !!app.plugins?.plugins?.[id];
		},
		PLUGIN_ID,
		{ timeout },
	);
}

/** Stores each secret through Obsidian's own API, as its settings do, so plugins find it as they load. */
async function seedSecrets(page: Page, secrets: Record<string, string>): Promise<void> {
	await page.evaluate((toStore) => {
		const { app } = window as unknown as ObsidianWindow;
		for (const [id, secret] of Object.entries(toStore)) {
			if (!app) throw new Error('no Obsidian app to store secrets in');
			app.secretStorage.setSecret(id, secret);
		}
	}, secrets);
}

function prepareVault({ vault, settings, files }: LaunchOptions, vaultPath: string): void {
	const source = path.join(REPO_ROOT, 'tests', 'e2e', 'vaults', vault);
	if (!existsSync(source)) throw new Error(`No test vault at ${source}`);
	cpSync(source, vaultPath, { recursive: true });
	for (const [file, content] of Object.entries(files ?? {})) {
		const to = path.join(vaultPath, file);
		mkdirSync(path.dirname(to), { recursive: true });
		writeFileSync(to, content);
	}

	const config = path.join(vaultPath, '.obsidian');
	const pluginDir = path.join(config, 'plugins', PLUGIN_ID);
	mkdirSync(pluginDir, { recursive: true });
	for (const file of PLUGIN_FILES) {
		const from = path.join(REPO_ROOT, file);
		if (existsSync(from)) cpSync(from, path.join(pluginDir, file));
	}
	if (settings) writeFileSync(path.join(pluginDir, 'data.json'), JSON.stringify(settings, null, '\t'));
	writeFileSync(path.join(config, 'community-plugins.json'), JSON.stringify([PLUGIN_ID]));
}

/** Registers the vault as open, so Obsidian opens it straight away instead of the vault picker. */
function prepareConfig(configHome: string, vaultPath: string): void {
	const dir = path.join(configHome, 'obsidian');
	mkdirSync(dir, { recursive: true });
	const id = Math.random().toString(16).slice(2, 18).padEnd(16, '0');
	writeFileSync(
		path.join(dir, 'obsidian.json'),
		JSON.stringify({ updateDisabled: true, vaults: { [id]: { path: vaultPath, ts: Date.now(), open: true } } }),
	);
}

/** Reads the DevTools URL that Electron prints on stderr once it listens. */
function devtoolsEndpoint(child: ChildProcess, logs: string[], remaining: Remaining): Promise<string> {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error('timed out waiting for DevTools')), remaining());
		child.once('exit', (code) => {
			clearTimeout(timer);
			reject(new Error(`Obsidian exited with code ${code}`));
		});
		child.stderr?.on('data', (data: Buffer) => {
			const text = data.toString();
			logs.push(text);
			const match = /DevTools listening on (ws:\/\/[^\s]+)/.exec(text);
			if (match?.[1]) {
				clearTimeout(timer);
				resolve(match[1].replace(/\/devtools\/browser\/.*$/, '').replace(/^ws:/, 'http:'));
			}
		});
	});
}

/** The window showing the vault (not the starter or vault picker window). */
async function vaultWindow(browser: Browser, remaining: Remaining): Promise<Page> {
	const page = await poll(() => windows(browser).find((p) => p.url().includes('/index.html')), remaining());
	if (!page) throw new Error('no vault window opened');
	return page;
}

/**
 * Trusting the vault opens Settings in a second window, which then takes Obsidian's `activeWindow`
 * and swallows modals such as the command palette. Close it and give the vault window focus back.
 */
async function closeOtherWindows(browser: Browser, main: Page, remaining: Remaining): Promise<void> {
	const others = () => windows(browser).filter((p) => p !== main);
	// It appears just after the plugins load: wait for it, however slow the machine.
	const opened = await poll(() => (others().length > 0 ? true : undefined), remaining());
	if (!opened) throw new Error('the Settings window that trusting the vault opens never appeared');
	for (const page of others()) await page.close();
	await focusWindow(main, remaining());
}

/** Brings `page` to the front and waits until Obsidian takes it as its `activeWindow`, so modals open there. */
export async function focusWindow(page: Page, timeout: number): Promise<void> {
	await page.bringToFront();
	await page.waitForFunction(() => (window as unknown as ObsidianWindow).activeWindow === window, undefined, {
		timeout,
	});
}

/** Every open Obsidian window. */
export function windows(browser: Browser): Page[] {
	return browser.contexts().flatMap((c) => c.pages());
}

/** Calls `find` until it returns a value, or until `timeoutMs` has passed (then `undefined`). */
export async function poll<T>(find: () => T | undefined, timeoutMs: number): Promise<T | undefined> {
	const deadline = Date.now() + timeoutMs;
	for (;;) {
		const found = find();
		if (found !== undefined || Date.now() >= deadline) return found;
		await new Promise((r) => setTimeout(r, 100));
	}
}

interface Display {
	env: Record<string, string>;
	stop(): Promise<void>;
}

/** Uses the current display, or starts a virtual one with Xvfb on Linux when there is none. */
async function startDisplay(remaining: Remaining): Promise<Display> {
	if (process.platform !== 'linux' || process.env.DISPLAY) return { env: {}, stop: async () => undefined };
	// eslint-disable-next-line sonarjs/no-os-command-from-path -- Test-only, and where Xvfb is installed varies.
	const xvfb = spawn('Xvfb', ['-displayfd', '1', '-screen', '0', '1280x800x24', '-nolisten', 'tcp'], {
		stdio: ['ignore', 'pipe', 'ignore'],
	});
	const stop = () => killAndWait(xvfb, () => xvfb.kill());
	try {
		const display = await new Promise<string>((resolve, reject) => {
			const timer = setTimeout(() => reject(new Error('timed out waiting for Xvfb')), remaining());
			xvfb.once('error', () => reject(new Error('Xvfb not found: install it (apt-get install xvfb) or set DISPLAY.')));
			xvfb.once('exit', (code, signal) => reject(new Error(`Xvfb exited (${signal ?? code}) before it started.`)));
			xvfb.stdout?.once('data', (data: Buffer) => {
				clearTimeout(timer);
				resolve(data.toString().trim());
			});
		});
		return { env: { DISPLAY: `:${display}` }, stop };
	} catch (error) {
		await stop();
		throw error;
	}
}

/** Kills Obsidian's whole process group, so no renderer or GPU process outlives it. */
function killGroup(child: ChildProcess): () => void {
	return () => {
		// Windows has no process groups: only the main process can be killed this way.
		if (process.platform === 'win32' || child.pid === undefined) child.kill('SIGKILL');
		else process.kill(-child.pid, 'SIGKILL');
	};
}

/** Runs `kill`, then waits until the process has exited. */
async function killAndWait(child: ChildProcess, kill: () => void): Promise<void> {
	const running = child.exitCode === null && child.signalCode === null && child.pid !== undefined;
	const exited = running ? new Promise((resolve) => child.once('exit', resolve)) : undefined;
	try {
		kill();
	} catch {
		// Already gone.
	}
	await exited;
}
