/** Turns texts into embeddings with Voyage, kept free of `obsidian` imports so it can be tested. */

/** The only model used: similarity cutoffs hold for one model alone (ADR 0003). */
export const EMBEDDING_MODEL = 'voyage-4-large';

/** The model's default dimension, which the similarity trial used. */
export const EMBEDDING_DIMENSION = 1024;

/** The most texts Voyage takes in one request. */
export const MAX_TEXTS_PER_REQUEST = 1_000;

/**
 * The most UTF-8 bytes put together in one request, to fit the 10,000 tokens a minute Voyage allows without a
 * payment card. It takes a token to be about 3 bytes: a Japanese or Chinese character, or three English letters.
 * One note can hold more by itself, up to 90,000 bytes. That is still within the 120,000 tokens Voyage takes in
 * a request, as a byte is at most one token.
 */
export const MAX_BYTES_PER_REQUEST = 30_000;

/** How long to wait for an answer, as a request that is never answered would stall processing for good. */
export const REQUEST_TIMEOUT_MS = 120_000;

const VOYAGE_URL = 'https://api.voyageai.com/v1/embeddings';

/** Why texts couldn't be embedded. `offline` is when Voyage couldn't be reached, not when it took too long. Never holds what Voyage or the network said, which could repeat the key. */
export type EmbeddingFailure = 'rejected-key' | 'no-credit' | 'too-many-requests' | 'offline' | 'text-refused' | 'other';

export type EmbeddingResult =
	/** One embedding for each text, in the same order. */
	{ ok: true; embeddings: number[][] } | { ok: false; reason: EmbeddingFailure };

export interface EmbeddingService {
	/** Embeds `texts` with the user's `key`. Never rejects: a failure is a result. */
	embed(texts: string[], key: string): Promise<EmbeddingResult>;
}

export interface HttpRequest {
	url: string;
	method: string;
	contentType: string;
	headers: Record<string, string>;
	body: string;
}

/** Sends a request and resolves with the answer, whatever its status. Rejects if Voyage can't be reached. */
export type SendRequest = (request: HttpRequest) => Promise<{ status: number; text: string }>;

export class VoyageEmbeddingService implements EmbeddingService {
	constructor(private readonly send: SendRequest) {}

	async embed(texts: string[], key: string): Promise<EmbeddingResult> {
		let response: { status: number; text: string } | null;
		try {
			response = await this.sendInTime({
				url: VOYAGE_URL,
				method: 'POST',
				contentType: 'application/json',
				headers: { Authorization: `Bearer ${key}` },
				// No input_type: notes are compared with each other, so none is a query or a document.
				body: JSON.stringify({ input: texts, model: EMBEDDING_MODEL, truncation: true }),
			});
		} catch {
			return { ok: false, reason: 'offline' };
		}
		if (!response) return { ok: false, reason: 'other' };
		if (response.status !== 200) return { ok: false, reason: failureOf(response.status) };
		const embeddings = parseEmbeddings(response.text, texts.length);
		return embeddings ? { ok: true, embeddings } : { ok: false, reason: 'other' };
	}

	/** The answer, or null if it takes longer than {@link REQUEST_TIMEOUT_MS}. */
	private async sendInTime(request: HttpRequest): Promise<{ status: number; text: string } | null> {
		let timer = 0;
		const timeout = new Promise<null>((resolve) => {
			timer = window.setTimeout(() => resolve(null), REQUEST_TIMEOUT_MS);
		});
		try {
			return await Promise.race([this.send(request), timeout]);
		} finally {
			window.clearTimeout(timer);
		}
	}
}

function failureOf(status: number): EmbeddingFailure {
	switch (status) {
		case 401:
			return 'rejected-key';
		case 402:
			return 'no-credit';
		case 429:
			return 'too-many-requests';
		case 400:
		case 413:
		case 422:
			return 'text-refused';
		default:
			return 'other';
	}
}

/** The embeddings in Voyage's answer, in the order of the texts sent, or null if it isn't one good embedding for each. */
function parseEmbeddings(text: string, count: number): number[][] | null {
	let answer: unknown;
	try {
		answer = JSON.parse(text);
	} catch {
		return null;
	}
	const data = (answer as { data?: unknown } | null)?.data;
	if (!Array.isArray(data) || data.length !== count) return null;
	const byIndex = new Map<unknown, unknown>();
	for (const item of data as ({ index?: unknown; embedding?: unknown } | null)[]) byIndex.set(item?.index, item?.embedding);
	const embeddings: number[][] = [];
	for (let i = 0; i < count; i++) {
		const embedding = byIndex.get(i);
		if (!isEmbedding(embedding)) return null;
		embeddings.push(embedding);
	}
	return embeddings;
}

function isEmbedding(value: unknown): value is number[] {
	return Array.isArray(value) && value.length === EMBEDDING_DIMENSION && value.every((n) => typeof n === 'number');
}
