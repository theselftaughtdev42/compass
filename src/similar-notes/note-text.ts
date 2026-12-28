/** A note's text as it is embedded, and the fingerprint that tells when it has changed. */

/**
 * The most characters of a note that are sent. For ordinary English text, that also fits the 10,000 tokens a
 * minute Voyage allows without a payment card.
 */
export const MAX_TEXT_CHARS = 30_000;

const PROPERTIES = /^\uFEFF?---[ \t]*\r?\n(?:[\s\S]*?\r?\n)?---[ \t]*(?:\r?\n|$)/;

/**
 * The title, a blank line, then the body without its properties, cut to fit. `''` for a note with neither.
 * The similarity cutoffs hold only for text prepared as in their trial (scripts/similarity-trial.mjs).
 */
export function noteText(title: string, content: string): string {
	const body = content.replace(PROPERTIES, '').trim();
	const text = `${title}\n\n${body}`.trim().slice(0, MAX_TEXT_CHARS);
	// The cut can fall inside a character made of two units, such as an emoji. Half of one isn't valid text to send.
	return text.replace(/[\uD800-\uDBFF]$/, '');
}

/**
 * A short code that changes when `text` does (cyrb53, 53 bits). It isn't for security: Web Crypto's hashes
 * would do, but aren't there in every webview Obsidian runs in.
 */
export function fingerprint(text: string): string {
	let h1 = 0xdeadbeef;
	let h2 = 0x41c6ce57;
	for (let i = 0; i < text.length; i++) {
		const unit = text.charCodeAt(i);
		h1 = Math.imul(h1 ^ unit, 2654435761);
		h2 = Math.imul(h2 ^ unit, 1597334677);
	}
	h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
	h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
	return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}
