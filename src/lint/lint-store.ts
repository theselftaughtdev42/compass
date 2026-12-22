/** The plugin's one lint run, kept free of `obsidian` imports so it can be tested. */
import { LintIssue, lintNotes, MainNoteInput } from '../rules/lint';
import { LintOptions } from '../rules/title-heading';
import { isFolderSet, isInMainNotesFolderPath } from '../utils/folder-path';

/** How long an automatic re-lint waits after the last change. */
export const AUTO_LINT_MS = 1000;

/** One lint of the whole main notes folder. */
export interface LintRun {
	notes: MainNoteInput[];
	issues: LintIssue[];
	/** The main notes folder the run linted. */
	mainNotesFolder: string;
	/** When the run finished, in `Date.now()` milliseconds. */
	ranAt: number;
}

/** The settings a lint reads, as they are now. */
export interface LintSettings {
	mainNotesFolder: string;
	/** The **Lint automatically** setting. */
	autoLint: boolean;
	options: LintOptions;
}

/** What the store needs from the plugin. */
export interface LintStoreDeps {
	/** The main notes in `folder`, or null if the folder doesn't exist. */
	collect(folder: string): Promise<MainNoteInput[] | null>;
	settings(): LintSettings;
}

/**
 * Holds the latest lint run, which every lint surface shows. With **Lint automatically** on, it
 * lints once the workspace layout is ready, then re-lints after main note and setting changes.
 * With it off, it lints only when asked: a main note or setting change marks the run stale.
 */
export class LintStore {
	private latestRun: LintRun | null = null;
	private missing: string | null = null;
	private isStale = false;
	/** Counts lints started, so a lint that finishes after a newer one has started is dropped. */
	private started = 0;
	/** Counts changes that make results out of date, so a lint in flight when one happens is followed up. */
	private changes = 0;
	private timer: number | null = null;
	private disposed = false;
	private readonly listeners = new Set<() => void>();

	constructor(private readonly deps: LintStoreDeps) {}

	/** The latest run, or null before the first and while the main notes folder is missing. */
	get run(): LintRun | null {
		return this.latestRun;
	}

	/** Whether a main notes folder is set. Until it is, the store lints nothing. */
	get folderIsSet(): boolean {
		return isFolderSet(this.deps.settings().mainNotesFolder);
	}

	/** The main notes folder the latest lint couldn't find, or null once a lint finds it. */
	get missingFolder(): string | null {
		return this.missing;
	}

	/** The **Lint automatically** setting. */
	get autoLint(): boolean {
		return this.deps.settings().autoLint;
	}

	/** Whether a main note or setting changed since the run, with **Lint automatically** off. */
	get stale(): boolean {
		return this.isStale;
	}

	/** Calls `listener` whenever the store's state, or a setting, changes. Returns a function that stops it. */
	onChange(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	/** Lints now, cancelling any pending re-lint. Resolves once the lint finishes or a newer one supersedes it. */
	async lint(): Promise<void> {
		this.cancel();
		const id = ++this.started;
		const { mainNotesFolder: folder, options } = this.deps.settings();
		if (!isFolderSet(folder)) {
			// No folder set: read nothing and keep no run.
			this.latestRun = null;
			this.missing = null;
			this.isStale = false;
			this.emit();
			return;
		}
		const changesBefore = this.changes;
		const notes = await this.deps.collect(folder);
		if (id !== this.started) return;
		if (notes) {
			const issues = lintNotes(notes, options);
			this.latestRun = { notes, issues, mainNotesFolder: folder, ranAt: Date.now() };
			this.missing = null;
		} else {
			// Wipe the run, so nothing reports issues for a folder that isn't there.
			this.latestRun = null;
			this.missing = folder;
		}
		this.isStale = false;
		this.emit();
		// A change landed while the lint was in flight, so the lint may have missed it.
		if (this.changes !== changesBefore) this.outOfDate();
	}

	/** Lints once the workspace layout is ready, with **Lint automatically** on. */
	layoutReady(): void {
		if (this.autoLint) void this.lint();
	}

	/** Takes note of a changed file at each of `paths`; only notes in the main notes folder, at any depth, count. */
	mainNoteChanged(...paths: string[]): void {
		const { mainNotesFolder } = this.deps.settings();
		if (!paths.some((path) => isInMainNotesFolderPath(path, mainNotesFolder))) return;
		// Stryker disable next-line UpdateOperator: `changes` is only compared for inequality, so counting down works the same.
		this.changes++;
		this.outOfDate();
	}

	/**
	 * Re-lints after a setting changed with **Lint automatically** on, else marks the run stale.
	 * Pass `affectsResults: false` for a setting the lint doesn't read; listeners are still told.
	 */
	settingsChanged({ affectsResults = true }: { affectsResults?: boolean } = {}): void {
		if (affectsResults) {
			// Stryker disable next-line UpdateOperator: `changes` is only compared for inequality, so counting down works the same.
			this.changes++;
			if (this.autoLint) this.schedule();
			else this.markStale();
		}
		this.emit();
	}

	/**
	 * Lints after **Lint automatically** is turned on. Turning it off cancels any queued re-lint and
	 * marks the run that re-lint would have replaced stale; a current run stays current.
	 */
	autoLintChanged(): void {
		if (this.autoLint) {
			this.schedule();
		} else if (this.timer !== null) {
			this.cancel();
			this.markStale();
		}
		this.emit();
	}

	/** Cancels any pending re-lint, drops any lint in flight and stops all listeners. */
	dispose(): void {
		this.disposed = true;
		// Stryker disable next-line UpdateOperator: either way the lint in flight no longer matches, and nothing calls `lint()` after dispose: Obsidian removes the commands and views that do on unload.
		this.started++;
		this.cancel();
		this.listeners.clear();
	}

	private hasLinted(): boolean {
		return this.latestRun !== null || this.missing !== null;
	}

	/** Re-lints with **Lint automatically** on, else marks the run stale. Nothing before the first lint. */
	private outOfDate(): void {
		if (!this.hasLinted()) return;
		if (this.autoLint) this.schedule();
		else if (this.markStale()) this.emit();
	}

	/** Marks the run stale, if there is one. Returns whether that changed anything. */
	private markStale(): boolean {
		if (!this.latestRun || this.isStale) return false;
		this.isStale = true;
		return true;
	}

	/** Lints once changes have stopped for {@link AUTO_LINT_MS}, dropping any lint in flight. */
	private schedule(): void {
		if (this.disposed) return;
		this.cancel();
		// The lint in flight is out of date and the re-lint replaces it.
		this.started++;
		this.timer = window.setTimeout(() => {
			this.timer = null;
			void this.lint();
		}, AUTO_LINT_MS);
	}

	private cancel(): void {
		if (this.timer === null) return;
		window.clearTimeout(this.timer);
		this.timer = null;
	}

	private emit(): void {
		for (const listener of this.listeners) listener();
	}
}
