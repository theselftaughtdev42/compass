/**
 * The runtime pieces of `obsidian` that unit tests reach, which `vitest.config.ts` aliases
 * `obsidian` to: the package ships only types. Keep each stand-in as small as its callers need.
 */

export abstract class TAbstractFile {
	name: string;
	constructor(public path: string) {
		this.name = path.slice(path.lastIndexOf('/') + 1);
	}
}

export class TFile extends TAbstractFile {
	basename: string;
	extension: string;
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

export const Platform = { isMobile: false };
