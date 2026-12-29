/**
 * A stand-in for Voyage on this machine. Every test's Obsidian gets launch options that point Voyage's address
 * at it, so the normal build is tested and no test can reach the real Voyage.
 */
import { execFileSync } from 'node:child_process';
import { createHash, X509Certificate } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';

const VOYAGE_HOST = 'api.voyageai.com';

/** Where Linux and macOS have it. A fixed path, so that nothing else on `PATH` is run in its place. */
const OPENSSL = process.env.OPENSSL_PATH ?? '/usr/bin/openssl';

/** A certificate for Voyage's address that only an Obsidian launched to trust it accepts. */
export interface FakeCertificate {
	key: string;
	cert: string;
}

export interface VoyageRequest {
	path: string;
	authorization: string | undefined;
	body: { input: string[]; [field: string]: unknown };
}

export interface FakeVoyage {
	/** Every request so far, oldest first. */
	requests: VoyageRequest[];
	/** Every text sent so far. */
	texts(): string[];
	/** The status to answer with from now on. Anything but 200 is a refusal, which repeats the key as a real one could. */
	status: number;
	/** Refuses with status 400 each request with a text that has this in it, as if it couldn't be embedded. */
	refuse: string | null;
	/** Leaves requests from now on without an answer, until {@link release}. */
	hold(): void;
	release(): void;
	/** The launch options that point Voyage's address here. */
	launchArgs: string[];
	close(): Promise<void>;
}

export function makeCertificate(): FakeCertificate {
	const dir = mkdtempSync(path.join(os.tmpdir(), 'compass-e2e-cert-'));
	const [key, cert] = [path.join(dir, 'key.pem'), path.join(dir, 'cert.pem')];
	try {
		const options = ['-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '2', '-subj', `/CN=${VOYAGE_HOST}`];
		execFileSync(OPENSSL, ['req', '-x509', ...options, '-keyout', key, '-out', cert], { stdio: 'pipe' });
		return { key: readFileSync(key, 'utf8'), cert: readFileSync(cert, 'utf8') };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

export async function startFakeVoyage(certificate: FakeCertificate): Promise<FakeVoyage> {
	let held: (() => void)[] | null = null;
	const server = createServer(certificate, (request, response) => {
		const chunks: Buffer[] = [];
		request.on('data', (chunk: Buffer) => chunks.push(chunk));
		request.on('end', () => {
			const { authorization } = request.headers;
			const body = JSON.parse(Buffer.concat(chunks).toString()) as VoyageRequest['body'];
			voyage.requests.push({ path: request.url ?? '', authorization, body });
			const answer = () => {
				const refused = voyage.refuse !== null && body.input.some((text) => text.includes(voyage.refuse ?? ''));
				const status = refused ? 400 : voyage.status;
				response.writeHead(status, { 'Content-Type': 'application/json' });
				const data = body.input.map((text, index) => ({ object: 'embedding', index, embedding: embeddingOf(text) }));
				response.end(JSON.stringify(status === 200 ? { object: 'list', data } : { detail: `Refused: ${authorization}` }));
			};
			if (held) held.push(answer);
			else answer();
		});
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	const { port } = server.address() as AddressInfo;
	const publicKey = new X509Certificate(certificate.cert).publicKey.export({ type: 'spki', format: 'der' });

	const voyage: FakeVoyage = {
		requests: [],
		texts: () => voyage.requests.flatMap(({ body }) => body.input),
		status: 200,
		refuse: null,
		hold: () => void (held ??= []),
		release: () => {
			const answers = held ?? [];
			held = null;
			for (const answer of answers) answer();
		},
		launchArgs: [
			`--host-resolver-rules=MAP ${VOYAGE_HOST}:443 127.0.0.1:${port}`,
			`--ignore-certificate-errors-spki-list=${createHash('sha256').update(publicKey).digest('base64')}`,
			// A proxy, such as one set in the environment, would look the address up itself and reach the real Voyage.
			'--no-proxy-server',
		],
		close: async () => {
			server.closeAllConnections();
			await new Promise((resolve) => server.close(resolve));
		},
	};
	return voyage;
}

/**
 * Made up, but the same each time for the same text. A text that says `similarity 0.7` is exactly that similar to
 * one that says `similarity 1`. Texts that don't say are hardly similar to any.
 */
function embeddingOf(text: string): number[] {
	const said = /similarity ([\d.]+\d|\d)/.exec(text)?.[1];
	if (said !== undefined) {
		const similarity = Number(said);
		return Array.from({ length: 1024 }, (_, i) => [similarity, Math.sqrt(1 - similarity ** 2)][i] ?? 0);
	}
	const hash = createHash('sha256').update(text).digest();
	return Array.from({ length: 1024 }, (_, i) => ((hash[i % hash.length] ?? 0) - 128) / 4096);
}
