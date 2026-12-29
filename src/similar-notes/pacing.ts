/** When the note index may next send notes to Voyage, and how many at once, after what Voyage has answered so far. */
import { MAX_BYTES_PER_REQUEST, MAX_TEXTS_PER_REQUEST } from './embedding-service';

/** How long to wait before trying again after each failure in a row. One more failure stops processing. */
export const RETRY_AFTER_MS = [10_000, 30_000, 60_000, 5 * 60_000, 15 * 60_000];

/** How far apart requests are kept once Voyage has had too many, as it counts them by the minute. */
export const SLOW_EVERY_MS = 60_000;

/** How many times in a row Voyage can have had too many requests before that counts as a failure. */
export const SLOW_TRIES = 5;

/** How long until Voyage is tried again while offline, as a device doesn't always say when it is back online. */
export const OFFLINE_CHECK_MS = 60_000;

/**
 * The most UTF-8 bytes that surely fit the 10,000 tokens a minute Voyage allows without a payment card, as a token
 * is at least one byte. A note over this may be refused as too many requests however long Compass waits.
 */
export const SAFE_BYTES = 10_000;

/** How many notes in a row can be refused before that says more about Voyage than about the notes. */
const REFUSED_IN_A_ROW = 5;

export class Pacing {
	/** When the next request may be sent. */
	sendAt = 0;
	/** Whether the latest request didn't reach Voyage. */
	offline = false;
	/** Whether requests are kept apart, because Voyage has had too many. */
	slowed = false;
	/** The most notes to send at once. Fewer after a refusal, to find the note it is about. */
	maxTexts = MAX_TEXTS_PER_REQUEST;
	private failures = 0;
	private tooMany = 0;
	private refused = 0;
	/** Whether requests that should fit the limit without a payment card may not, as their text takes more tokens than most. */
	private dense = false;
	private answeredAt = 0;

	/** Whether requests are failing, and processing hasn't given up yet. */
	get failing(): boolean {
		return this.failures > 0;
	}

	/** The most UTF-8 bytes of text to put together in one request. */
	get maxBytes(): number {
		return this.dense ? SAFE_BYTES : MAX_BYTES_PER_REQUEST;
	}

	succeeded(): void {
		this.answered();
		this.failures = 0;
		this.tooMany = 0;
		this.refused = 0;
		this.maxTexts = Math.min(MAX_TEXTS_PER_REQUEST, this.maxTexts * 2);
	}

	/** Takes note of a failure, with the least time to wait after it. Returns whether to give up. */
	failed(atLeast = 0): boolean {
		this.answered();
		const wait = RETRY_AFTER_MS[this.failures];
		if (wait === undefined) return true;
		this.failures++;
		this.sendAt = Date.now() + Math.max(wait, atLeast);
		return false;
	}

	/** Slows down. Unless `mayBeTooLong`, a note that may never fit the limit, this can come to a failure. Returns whether to give up. */
	hadTooMany(mayBeTooLong: boolean): boolean {
		this.slowed = true;
		this.answered();
		if (mayBeTooLong) return false;
		this.tooMany++;
		if (this.tooMany > 1) this.dense = true;
		if (this.tooMany < SLOW_TRIES) return false;
		this.tooMany = 0;
		return this.failed(SLOW_EVERY_MS);
	}

	/** Takes note that `count` notes sent together were refused. Returns whether to give up. */
	wasRefused(count: number): boolean {
		this.answered();
		if (count > 1) {
			this.maxTexts = Math.ceil(count / 2);
			return false;
		}
		this.maxTexts = MAX_TEXTS_PER_REQUEST;
		this.refused++;
		return this.refused % REFUSED_IN_A_ROW === 0 && this.failed();
	}

	/** Waits to be back online, which counts as no failure. */
	wentOffline(): void {
		this.offline = true;
		this.sendAt = Date.now() + OFFLINE_CHECK_MS;
	}

	/** Takes note that there is nothing left to send. */
	finished(): void {
		this.offline = false;
		this.slowed = false;
		this.dense = false;
	}

	/** Lets the next request be sent at once, or as soon as Voyage's limit allows. */
	hurry(): void {
		this.sendAt = Math.min(this.sendAt, this.slowed ? this.answeredAt + SLOW_EVERY_MS : 0);
	}

	/** Starts counting failures again, once processing that gave up goes on. */
	restart(): void {
		this.failures = 0;
		this.tooMany = 0;
		this.sendAt = 0;
	}

	private answered(): void {
		this.offline = false;
		this.answeredAt = Date.now();
		this.sendAt = this.slowed ? this.answeredAt + SLOW_EVERY_MS : 0;
	}
}
