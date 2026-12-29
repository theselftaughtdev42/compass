import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EMBEDDING_DIMENSION, HttpRequest, REQUEST_TIMEOUT_MS, SendRequest, VoyageEmbeddingService } from './embedding-service';

const KEY = 'pa-made-up';
const vector = (value: number) => Array.from({ length: EMBEDDING_DIMENSION }, () => value);
const answer = (data: unknown, status = 200) => ({ status, text: JSON.stringify({ data }) });

beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal('window', { setTimeout, clearTimeout });
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

const embed = (send: SendRequest, texts = ['one', 'two']) => new VoyageEmbeddingService(send).embed(texts, KEY);

describe('VoyageEmbeddingService', () => {
	it('asks as the similarity trial did, and returns embeddings in the order of the texts', async () => {
		const requests: HttpRequest[] = [];
		const result = await embed(async (request) => {
			requests.push(request);
			return answer([
				{ index: 1, embedding: vector(2) },
				{ index: 0, embedding: vector(1) },
			]);
		});
		expect(result).toEqual({ ok: true, embeddings: [vector(1), vector(2)] });
		expect(requests).toHaveLength(1);
		expect(requests[0]).toMatchObject({
			url: 'https://api.voyageai.com/v1/embeddings',
			method: 'POST',
			contentType: 'application/json',
			headers: { Authorization: `Bearer ${KEY}` },
		});
		expect(JSON.parse(requests[0]!.body)).toEqual({ input: ['one', 'two'], model: 'voyage-4-large', truncation: true });
		expect(vi.getTimerCount()).toBe(0);
	});

	it.each([
		[401, 'rejected-key'],
		[402, 'no-credit'],
		[429, 'too-many-requests'],
		[400, 'text-refused'],
		[500, 'other'],
	])('turns status %i into %s, without what Voyage said', async (status, reason) => {
		expect(await embed(async () => ({ status, text: `bad key ${KEY}` }))).toEqual({ ok: false, reason });
	});

	it('is offline when Voyage cannot be reached, without what the network said, but not when it takes too long', async () => {
		expect(await embed(() => Promise.reject(new Error(`net::ERR ${KEY}`)))).toEqual({ ok: false, reason: 'offline' });
		const waiting = embed(() => new Promise(() => {}));
		await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
		expect(await waiting).toEqual({ ok: false, reason: 'other' });
	});

	it.each([
		['not JSON', { status: 200, text: '<html>' }],
		['null', { status: 200, text: 'null' }],
		['too few', answer([{ index: 0, embedding: vector(1) }])],
		['one twice', answer([{ index: 0, embedding: vector(1) }, { index: 0, embedding: vector(1) }])],
		['the wrong dimension', answer([{ index: 0, embedding: [1] }, { index: 1, embedding: [1] }])],
	])('refuses an answer that is %s', async (_, response) => {
		expect(await embed(async () => response)).toEqual({ ok: false, reason: 'other' });
	});
});
