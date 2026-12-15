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
const STARTUP_TIMEOUT_MS = 60_000;

export interface LaunchOptions {
	/** A folder under `e2e/vaults/` to copy, or an absolute path to a vault. */
	vault: string;
	/** The plugin's settings, written to its `data.json` before Obsidian starts. */
	settings?: Record<string, unknown>;
}

export interface ObsidianApp {
	/** The vault window. `window.app` in it is Obsidian's `App`. */
	page: Page;
	/** Where the copy of the vault lives on disk for this run. */
	vaultPath: string;
	close(): Promise<void>;
}

/** Starts Obsidian on a fresh copy of the vault and waits until the plugin has loaded. */
export async function launchObsidian(options: LaunchOptions): Promise<ObsidianApp> {
	const executable = await obsidianExecutable();
	const mainJs = path.join(REPO_ROOT, 'main.js');
	if (!existsSync(mainJs)) throw new Error('main.js is missing: run `pnpm run build` first.');

	const root = mkdtempSync(path.join(os.tmpdir(), 'compass-e2e-'));
	const vaultPath = path.join(root, 'vault');
	const configHome = path.join(root, 'config');
	prepareVault(options, vaultPath);
	prepareConfig(configHome, vaultPath);

	const display = await ensureDisplay();
	const obsidian = spawn(
		executable,
		[
			'--no-sandbox',
			'--disable-gpu',
			'--disable-dev-shm-usage',
			'--remote-debugging-port=0',
			`--user-data-dir=${path.join(configHome, 'obsidian')}`,
		],
		{
			env: { ...process.env, ...display.env, HOME: root, XDG_CONFIG_HOME: configHome },
			stdio: ['ignore', 'pipe', 'pipe'],
		},
	);
	const logs: string[] = [];
	obsidian.stdout?.on('data', (d: Buffer) => logs.push(d.toString()));

	let browser: Browser | undefined;
	let page: Page | undefined;
	const close = async () => {
		await browser?.close().catch(() => undefined);
		if (obsidian.exitCode === null && obsidian.signalCode === null) {
			const exited = new Promise((resolve) => obsidian.once('exit', resolve));
			obsidian.kill('SIGKILL');
			await exited;
		}
		display.stop();
		rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
	};

	try {
		const endpoint = await devtoolsEndpoint(obsidian, logs);
		browser = await chromium.connectOverCDP(endpoint);
		page = await vaultWindow(browser);
		// A vault opened for the first time asks whether to trust its plugins: answer as a user would.
		const trust = page.getByRole('button', { name: 'Trust author and enable plugins' });
		await trust.click({ timeout: STARTUP_TIMEOUT_MS });
		await page.waitForFunction(
			(id) => {
				const app = (window as unknown as { app?: ObsidianInternals }).app;
				return !!app?.workspace?.layoutReady && !!app.plugins?.plugins?.[id];
			},
			PLUGIN_ID,
			{ timeout: STARTUP_TIMEOUT_MS },
		);
		await closeOtherWindows(browser, page);
		return { page, vaultPath, close };
	} catch (error) {
		const shot = path.join(REPO_ROOT, 'e2e-results', 'startup-failure.png');
		await page?.screenshot({ path: shot }).catch(() => undefined);
		await close();
		throw new Error(`Obsidian did not start: ${String(error)}\nScreenshot (if any): ${shot}\n--- Obsidian output ---\n${logs.join('')}`);
	}
}

/** The bits of Obsidian's undocumented `App` the launcher waits on. */
interface ObsidianInternals {
	workspace?: { layoutReady?: boolean };
	plugins?: { plugins?: Record<string, unknown> };
}

function prepareVault({ vault, settings }: LaunchOptions, vaultPath: string): void {
	const source = path.isAbsolute(vault) ? vault : path.join(REPO_ROOT, 'e2e', 'vaults', vault);
	if (!existsSync(source)) throw new Error(`No test vault at ${source}`);
	cpSync(source, vaultPath, { recursive: true });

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
function devtoolsEndpoint(child: ChildProcess, logs: string[]): Promise<string> {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error('timed out waiting for DevTools')), STARTUP_TIMEOUT_MS);
		child.once('exit', (code) => reject(new Error(`Obsidian exited with code ${code}`)));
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
async function vaultWindow(browser: Browser): Promise<Page> {
	const deadline = Date.now() + STARTUP_TIMEOUT_MS;
	while (Date.now() < deadline) {
		for (const context of browser.contexts()) {
			for (const page of context.pages()) {
				if (page.url().includes('/index.html')) return page;
			}
		}
		await new Promise((r) => setTimeout(r, 250));
	}
	throw new Error('no vault window opened');
}

/**
 * Trusting the vault opens Settings in a second window, which then takes Obsidian's `activeWindow`
 * and swallows modals such as the command palette. Close it and give the vault window focus back.
 */
async function closeOtherWindows(browser: Browser, main: Page): Promise<void> {
	const others = () => browser.contexts().flatMap((c) => c.pages()).filter((p) => p !== main);
	// The settings window appears just after the plugins load.
	const deadline = Date.now() + 3_000;
	while (others().length === 0 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
	for (const page of others()) await page.close();
	await main.bringToFront();
	await main.waitForFunction(() => (window as unknown as { activeWindow: Window }).activeWindow === window);
}

/** Uses the current display, or starts a virtual one with Xvfb on Linux when there is none. */
async function ensureDisplay(): Promise<{ env: Record<string, string>; stop: () => void }> {
	if (process.platform !== 'linux' || process.env.DISPLAY) return { env: {}, stop: () => undefined };
	const xvfb = spawn('Xvfb', ['-displayfd', '1', '-screen', '0', '1280x800x24', '-nolisten', 'tcp'], {
		stdio: ['ignore', 'pipe', 'ignore'],
	});
	const display = await new Promise<string>((resolve, reject) => {
		xvfb.once('error', () => reject(new Error('Xvfb not found: install it (apt-get install xvfb) or set DISPLAY.')));
		xvfb.stdout?.once('data', (data: Buffer) => resolve(data.toString().trim()));
	});
	return { env: { DISPLAY: `:${display}` }, stop: () => xvfb.kill() };
}
