import type { IndexFolder } from '../../similar-notes/index-files';

/** An index folder held in memory, and its files by name. */
export function memoryFolder(initial: Record<string, string> = {}) {
	const files = new Map(Object.entries(initial));
	const folder: IndexFolder = {
		list: () => [...files].map(([name, content]) => ({ name, version: content })),
		read: async (name) => files.get(name) ?? '',
		create: async (name, content) => {
			if (files.has(name)) throw new Error('File already exists.');
			files.set(name, content);
		},
		update: async (name, change) => {
			const content = files.get(name);
			if (content === undefined) return false;
			files.set(name, change(content));
			return true;
		},
	};
	return { folder, files };
}
