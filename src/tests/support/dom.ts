/**
 * Obsidian's additions to `HTMLElement` (`createDiv`, `toggleClass` and so on), installed on a test
 * DOM. Import this from a test that runs under `@vitest-environment happy-dom`.
 */

interface ElOptions {
	cls?: string | string[];
	text?: string;
	attr?: Record<string, string | number | boolean | null>;
}

function classes(cls: string | string[]): string[] {
	return (Array.isArray(cls) ? cls : [cls]).flatMap((c) => c.split(' ')).filter((c) => c !== '');
}

function setAttrs(el: HTMLElement, attrs: Record<string, string | number | boolean | null>): void {
	for (const [name, value] of Object.entries(attrs)) {
		if (value === null) el.removeAttribute(name);
		else el.setAttribute(name, String(value));
	}
}

function createEl(this: HTMLElement, tag: string, options: ElOptions | string = {}): HTMLElement {
	const o = typeof options === 'string' ? { cls: options } : options;
	const el = document.createElement(tag);
	if (o.cls) el.classList.add(...classes(o.cls));
	if (o.text !== undefined) el.textContent = o.text;
	if (o.attr) setAttrs(el, o.attr);
	this.appendChild(el);
	return el;
}

const methods: Record<string, (this: HTMLElement, ...args: never[]) => unknown> = {
	createEl,
	createDiv(this: HTMLElement, options?: ElOptions | string) {
		return createEl.call(this, 'div', options);
	},
	createSpan(this: HTMLElement, options?: ElOptions | string) {
		return createEl.call(this, 'span', options);
	},
	empty(this: HTMLElement) {
		this.replaceChildren();
	},
	addClass(this: HTMLElement, ...cls: string[]) {
		this.classList.add(...classes(cls));
	},
	removeClass(this: HTMLElement, ...cls: string[]) {
		this.classList.remove(...classes(cls));
	},
	hasClass(this: HTMLElement, cls: string) {
		return this.classList.contains(cls);
	},
	toggleClass(this: HTMLElement, cls: string, value: boolean) {
		this.classList.toggle(cls, value);
	},
	setText(this: HTMLElement, text: string) {
		this.textContent = text;
	},
	appendText(this: HTMLElement, text: string) {
		this.append(text);
	},
	setAttr(this: HTMLElement, name: string, value: string | number | boolean | null) {
		setAttrs(this, { [name]: value });
	},
	setAttrs(this: HTMLElement, attrs: Record<string, string | number | boolean | null>) {
		setAttrs(this, attrs);
	},
	toggle(this: HTMLElement, show: boolean) {
		this.style.display = show ? '' : 'none';
	},
};

for (const [name, fn] of Object.entries(methods)) {
	Object.defineProperty(HTMLElement.prototype, name, { value: fn, configurable: true, writable: true });
}

/** Presses `key` on `el`. Returns whether the event's default was prevented. */
export function press(el: Element, key: string): boolean {
	const evt = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
	el.dispatchEvent(evt);
	return evt.defaultPrevented;
}

/** The trimmed text of each element matching `selector` under `root`. */
export function texts(root: ParentNode, selector: string): string[] {
	return Array.from(root.querySelectorAll(selector), (el) => el.textContent?.trim() ?? '');
}
