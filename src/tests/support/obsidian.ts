/**
 * The runtime pieces of `obsidian` that unit tests reach, which `vitest.config.ts` aliases
 * `obsidian` to: the package ships only types. Keep each stand-in as small as its callers need.
 */

import { vi } from 'vitest';

export abstract class TAbstractFile {
	name: string;
	parent: TFolder | null = null;
	constructor(public path: string) {
		this.name = path.slice(path.lastIndexOf('/') + 1);
	}
}

export class TFile extends TAbstractFile {
	basename: string;
	extension: string;
	stat = { ctime: 0, mtime: 0, size: 0 };
	constructor(path: string) {
		super(path);
		const dot = this.name.lastIndexOf('.');
		this.basename = dot === -1 ? this.name : this.name.slice(0, dot);
		this.extension = dot === -1 ? '' : this.name.slice(dot + 1);
	}
}

export class TFolder extends TAbstractFile {
	constructor(
		path: string,
		public children: TAbstractFile[] = [],
	) {
		super(path);
		for (const child of children) child.parent = this;
	}
}

export const Vault = {
	recurseChildren(root: TFolder, cb: (file: TAbstractFile) => unknown): void {
		cb(root);
		for (const child of root.children) {
			if (child instanceof TFolder) Vault.recurseChildren(child, cb);
			else cb(child);
		}
	},
};

/** Each test says what it answers. No test reaches the network. */
export const requestUrl = vi.fn<(request: unknown) => Promise<{ status: number; text: string }>>();

export const Platform = { isMobile: false };

/** Records each notice's message, oldest first, so tests can read what was shown. */
export class Notice {
	static messages: string[] = [];
	constructor(message: string) {
		Notice.messages.push(message);
	}
}

/** Obsidian's `normalizePath`, near enough: one `/` between parts, none at either end, `/` for empty. */
export function normalizePath(path: string): string {
	const normalized = path.replace(/[\\/]+/g, '/').replace(/^\/|\/$/g, '');
	return normalized === '' ? '/' : normalized;
}

/** Runs `fn` at most once per `ms`, at the start (as Compass calls it); `run()` flushes. */
export function debounce<A extends unknown[]>(fn: (...args: A) => unknown, ms: number) {
	let timer: ReturnType<typeof setTimeout> | null = null;
	let pending: A | null = null;
	const debounced = (...args: A) => {
		pending = args;
		if (timer) return debounced;
		timer = setTimeout(() => {
			timer = null;
			if (pending) fn(...pending);
			pending = null;
		}, ms);
		return debounced;
	};
	return debounced;
}

/** The icon's name, so tests can see which icon was set. */
export function setIcon(el: HTMLElement, icon: string): void {
	el.dataset.icon = icon;
}

export function setTooltip(el: HTMLElement, tooltip: string): void {
	el.dataset.tooltip = tooltip;
}

export const Keymap = {
	isModEvent: (evt?: MouseEvent | KeyboardEvent | null) => !!(evt && (evt.ctrlKey || evt.metaKey)),
};

/** Collects what a component registers; `unload()` runs the cleanups. */
class Component {
	readonly cleanups: (() => unknown)[] = [];
	readonly eventRefs: unknown[] = [];
	register(cb: () => unknown): void {
		this.cleanups.push(cb);
	}
	registerEvent(ref: unknown): void {
		this.eventRefs.push(ref);
	}
	registerDomEvent(el: HTMLElement, type: string, cb: (evt: Event) => unknown): void {
		el.addEventListener(type, cb);
		this.cleanups.push(() => el.removeEventListener(type, cb));
	}
	unload(): void {
		for (const cb of this.cleanups.splice(0)) cb();
	}
}

export class Plugin extends Component {
	constructor(
		public app: unknown,
		public manifest: unknown,
	) {
		super();
	}
	data: unknown = null;
	async loadData(): Promise<unknown> {
		return this.data;
	}
	async saveData(data: unknown): Promise<void> {
		this.data = structuredClone(data);
	}
}

/** Records each one made, so tests can choose a secret as a user would. */
export class SecretComponent {
	static created: SecretComponent[] = [];
	value = '';
	pick: (name: string | null) => unknown = () => undefined;
	constructor() {
		SecretComponent.created.push(this);
	}
	setValue(value: string): this {
		this.value = value;
		return this;
	}
	onChange(cb: (name: string | null) => unknown): this {
		this.pick = cb;
		return this;
	}
}

export class PluginSettingTab {
	refreshDomState(): void {}
	constructor(
		public app: unknown,
		public plugin: unknown,
	) {}
}

export class ItemView extends Component {
	app: unknown;
	contentEl: HTMLElement;
	constructor(public leaf: { app?: unknown }) {
		super();
		this.app = leaf.app;
		this.contentEl = document.createElement('div');
	}
}
