/** The plugin's one lint run, kept free of `obsidian` imports so it can be tested. */
import { LintIssue, lintMainNotes } from '../compass-rules/combined-lint';
import { CompassNoteInput } from '../compass-rules/lint';
import { LintOptions } from 'dotted-folgezettel';
import { affectsLint, isFolderSet, NoteFolders } from '../utils/folder-path';

/** How long a re-lint waits after the last change. */
export const AUTO_LINT_MS = 1000;

/** One lint of the whole main notes folder. */
export interface LintRun {
	notes: CompassNoteInput[];
	issues: LintIssue[];
	/** The main notes folder the run linted. */
	mainNotesFolder: string;
}

/**
 * How far the latest run can be trusted:
 * - `pending`: no lint yet covers every change that can affect the results;
 * - `clean` or `has-issues`: the run is up to date;
 * - `no-usable-folder`: the main notes folder isn't set or is missing.
 */
export type LintState = 'pending' | 'clean' | 'has-issues' | 'no-usable-folder';

/** The settings a lint reads, as they are now. */
export interface LintSettings extends NoteFolders {
	options: LintOptions;
}

/** What the store needs from the plugin. */
export interface LintStoreDeps {
	/** The notes to lint in the main notes folder, without sleeping notes, or null if the folder doesn't exist. */
	collect(folders: NoteFolders): Promise<CompassNoteInput[] | null>;
	settings(): LintSettings;
}

/**
 * Holds the latest lint run, which every lint surface shows, and alone decides when to lint: once
 * the workspace layout is ready, then after changes to main notes, their folder and settings.
 */
export class LintStore {
	private latestRun: LintRun | null = null;
	private missing: string | null = null;
	/** Counts lints started, so a lint that finishes after a newer one has started is dropped. */
	private started = 0;
	/** Counts changes that make results out of date, so a lint in flight when one happens is followed up. */
	private changes = 0;
	/** The value of {@link changes} when the last lint to finish started, or null before one has. */
	private covered: number | null = null;
	private timer: number | null = null;
	private disposed = false;
	private readonly listeners = new Set<() => void>();

	constructor(private readonly deps: LintStoreDeps) {}

	/** The latest run, or null before the first and while the main notes folder is missing. */
	get run(): LintRun | null {
		return this.latestRun;
	}

	/** Whether the results can be used. Until a lint catches up, {@link run} still holds the last one. */
	get state(): LintState {
		if (this.covered !== this.changes) return 'pending';
		if (!this.latestRun) return 'no-usable-folder';
		return this.latestRun.issues.length === 0 ? 'clean' : 'has-issues';
	}

	/** Whether a main notes folder is set. Until it is, the store lints nothing. */
	get folderIsSet(): boolean {
		return isFolderSet(this.deps.settings().mainNotesFolder);
	}

	/** The main notes folder the latest lint couldn't find, or null once a lint finds it. */
	get missingFolder(): string | null {
		return this.missing;
	}

	/** Calls `listener` whenever the store's state, or a setting, changes. Returns a function that stops it. */
	onChange(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	/** Lints, now that the workspace layout is ready. */
	layoutReady(): void {
		void this.lint();
	}

	/**
	 * Takes note of a created, deleted, renamed or re-indexed file or folder at each of `paths`, and
	 * re-lints if it can change the results: not for a sleeping note, say.
	 */
	pathsChanged(...paths: string[]): void {
		const folders = this.deps.settings();
		if (!paths.some((path) => affectsLint(path, folders))) return;
		const wasPending = this.state === 'pending';
		// Stryker disable next-line UpdateOperator: `changes` is only compared for inequality, so counting down works the same.
		this.changes++;
		this.relint();
		if (!wasPending) this.emit();
	}

	/**
	 * Re-lints after a setting changed. Pass `affectsResults: false` for a setting the lint doesn't
	 * read; listeners are still told.
	 */
	settingsChanged({ affectsResults = true }: { affectsResults?: boolean } = {}): void {
		if (affectsResults) {
			// Stryker disable next-line UpdateOperator: `changes` is only compared for inequality, so counting down works the same.
			this.changes++;
			this.schedule();
		}
		this.emit();
	}

	/** Cancels any pending re-lint, drops any lint in flight and stops all listeners. */
	dispose(): void {
		this.disposed = true;
		this.started++;
		this.cancel();
		this.listeners.clear();
	}

	/** Lints now, cancelling any pending re-lint. A lint that a newer one supersedes is dropped. */
	private async lint(): Promise<void> {
		this.cancel();
		const id = ++this.started;
		const { mainNotesFolder: folder, sleepingFolder, options } = this.deps.settings();
		if (!isFolderSet(folder)) {
			// No folder set: read nothing and keep no run.
			this.latestRun = null;
			this.missing = null;
			this.covered = this.changes;
			this.emit();
			return;
		}
		const changesBefore = this.changes;
		const notes = await this.deps.collect({ mainNotesFolder: folder, sleepingFolder });
		if (id !== this.started) return;
		if (notes) {
			const issues = lintMainNotes(notes, options);
			this.latestRun = { notes, issues, mainNotesFolder: folder };
			this.missing = null;
		} else {
			// Wipe the run, so nothing reports issues for a folder that isn't there.
			this.latestRun = null;
			this.missing = folder;
		}
		this.covered = changesBefore;
		this.emit();
		// A change landed while the lint was in flight, so the lint may have missed it.
		if (this.changes !== changesBefore) this.relint();
	}

	/** Schedules a re-lint. Nothing before the first lint, which is on its way. */
	private relint(): void {
		if (this.latestRun !== null || this.missing !== null) this.schedule();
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
