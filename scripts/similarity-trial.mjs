/**
 * Throwaway trial for issue #169: finds the two fixed numbers Similar notes needs, the similarity cutoff and
 * the line between strong and weak. Not part of the plugin, and nothing imports it.
 *
 * It embeds a vault's main notes and sleeping notes with Voyage, picks pairs from very similar to not similar at
 * all, asks which are similar in meaning, and only then works out the numbers. Needs Node 22 or later.
 *
 *   read -rs VOYAGE_API_KEY; export VOYAGE_API_KEY     (paste the key, press Enter)
 *   cd <vault>
 *   node <repo>/scripts/similarity-trial.mjs [--main "Main Notes"] [--sleeping "Sleeping"]
 *
 * Stop at any point and run it again to carry on. Once every pair is marked, `--cutoff 0.5 --strong 0.7` shows
 * how well numbers of your own separate them. Embeddings and marks are kept in ~/.compass-similarity-trial,
 * outside the repo: delete it when done, or to start again with new pairs. The key is never saved.
 */
import { createHash, randomInt } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, relative, sep } from 'node:path';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';

const MODEL = 'voyage-4-large';
const MAX_CHARS = 30_000;
const PAIR_COUNT = 40;
/** Keeps one note from filling the trial. */
const MAX_PAIRS_PER_NOTE = 4;
/** Lines of each note shown before asking for more. */
const PREVIEW_LINES = 25;
/** The strong line is the lowest at which at least this share of the pairs above it are similar. */
const STRONG_SHARE = 0.95;

const STATE_DIR = join(homedir(), '.compass-similarity-trial');
const EMBEDDINGS_FILE = join(STATE_DIR, 'embeddings.json');
const PAIRS_FILE = join(STATE_DIR, 'pairs.json');

const { values: options } = parseArgs({
	options: {
		main: { type: 'string', default: 'Main Notes' },
		sleeping: { type: 'string', default: 'Sleeping' },
		cutoff: { type: 'string' },
		strong: { type: 'string' },
	},
});

// --- Notes ---

/** Title and body, without the ID or properties, cut to fit. The plugin must prepare text the same way. */
function prepare(title, content) {
	const body = content.replace(/^\uFEFF?---[ \t]*\r?\n(?:[\s\S]*?\r?\n)?---[ \t]*(?:\r?\n|$)/, '').trim();
	return `${title}\n\n${body}`.trim().slice(0, MAX_CHARS);
}

/** Main notes sit directly in their folder and carry an ID. Sleeping notes have none, and may be in subfolders. */
function collectNotes() {
	const vault = realpathSync(process.cwd());
	if (!existsSync(join(vault, '.obsidian'))) fail('Run this from the top folder of your vault.');
	const read = (folder, recursive, titleOf) => {
		const root = folderInVault(vault, folder);
		return readdirSync(root, { recursive, withFileTypes: true })
			.filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
			.map((entry) => {
				const path = join(entry.parentPath, entry.name);
				return { path, text: prepare(titleOf(basename(entry.name, '.md')), readFileSync(path, 'utf8')) };
			});
	};
	const afterId = (name) => (name.includes('-') ? name.slice(name.indexOf('-') + 1) : '');
	return [...read(options.main, false, afterId), ...read(options.sleeping, true, (name) => name)]
		.filter((note) => note.text !== '')
		.map((note) => ({ ...note, hash: createHash('sha256').update(note.text).digest('hex') }));
}

/** The full path of a folder in the vault. Refuses any other, as its notes would be sent to Voyage. */
function folderInVault(vault, folder) {
	const names = readdirSync(vault, { recursive: true, withFileTypes: true })
		.filter((entry) => entry.isDirectory())
		.map((entry) => join(entry.parentPath, entry.name));
	const path = names.find((name) => relative(vault, name).split(sep).join('/') === folder);
	return path ?? fail(`No such folder in this vault: ${folder}`);
}

// --- Voyage ---

/** Embeds the texts not embedded yet, saving after each request so that a stopped run loses nothing. */
async function embedMissing(notes, embeddings) {
	const missing = [...new Map(notes.filter((n) => !embeddings[n.hash]).map((n) => [n.hash, n.text]))];
	if (missing.length === 0) return;

	console.log(`${missing.length} notes will be sent to Voyage, from:\n  ${options.main}\n  ${options.sleeping}`);
	console.log('Voyage trains on what it is sent unless you have opted out in your account.');
	if ((await ask('Send them? (y/n) ')) !== 'y') fail('Nothing sent.');
	const key = process.env.VOYAGE_API_KEY?.trim();
	if (!key) fail('Set VOYAGE_API_KEY first: read -rs VOYAGE_API_KEY; export VOYAGE_API_KEY');

	let done = 0;
	while (done < missing.length) {
		// Small enough for the 10,000 tokens a minute allowed without a payment card.
		const batch = [missing[done]];
		let chars = batch[0][1].length;
		for (const next of missing.slice(done + 1)) {
			chars += next[1].length;
			if (chars > MAX_CHARS) break;
			batch.push(next);
		}
		const vectors = await requestEmbeddings(batch.map(([, text]) => text), key);
		batch.forEach(([hash], i) => (embeddings[hash] = vectors[i]));
		save(EMBEDDINGS_FILE, embeddings);
		done += batch.length;
		console.log(`Embedded ${done} of ${missing.length}`);
	}
}

async function requestEmbeddings(input, key) {
	for (let attempt = 1; ; attempt++) {
		const response = await fetch('https://api.voyageai.com/v1/embeddings', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
			// No input_type: notes are compared with each other, so neither side is a query or a document.
			body: JSON.stringify({ input, model: MODEL, truncation: true }),
		});
		if (response.ok) {
			const { data } = await response.json();
			const vectors = data.sort((a, b) => a.index - b.index).map((item) => item.embedding);
			if (vectors.length !== input.length) fail('Voyage returned the wrong number of embeddings.');
			return vectors;
		}
		if (response.status !== 429 || attempt === 6) {
			fail(`Voyage refused with status ${Number(response.status)}. See https://docs.voyageai.com/docs/error-codes`);
		}
		console.log('Too many requests: waiting a minute.');
		await new Promise((done) => setTimeout(done, 61_000));
	}
}

function similarity(a, b) {
	let dot = 0;
	let aa = 0;
	let bb = 0;
	for (let i = 0; i < a.length; i++) {
		dot += a[i] * b[i];
		aa += a[i] * a[i];
		bb += b[i] * b[i];
	}
	return dot / Math.sqrt(aa * bb);
}

// --- Pairs ---

/**
 * Pairs spread evenly by score, from the most similar down to the 5th percentile, in random order. Keeps each
 * pair's text as it was embedded, so that editing a note midway changes nothing. Holds no scores.
 */
function pickPairs(notes, embeddings) {
	const unique = [...new Map(notes.map((note) => [note.hash, note])).values()];
	const all = unique.flatMap((a, i) =>
		unique.slice(i + 1).map((b) => ({ a, b, score: similarity(embeddings[a.hash], embeddings[b.hash]) })),
	);
	if (all.length < PAIR_COUNT) fail(`Only ${all.length} pairs of notes: too few for a trial.`);
	all.sort((x, y) => y.score - x.score);
	const high = all[0].score;
	const low = all[Math.floor(all.length * 0.95)].score;

	const uses = new Map();
	const picked = new Set();
	for (let i = 0; i < PAIR_COUNT; i++) {
		const target = high - ((high - low) * i) / (PAIR_COUNT - 1);
		let best = null;
		for (const pair of all) {
			if (picked.has(pair)) continue;
			if ([pair.a, pair.b].some((note) => (uses.get(note) ?? 0) >= MAX_PAIRS_PER_NOTE)) continue;
			if (!best || Math.abs(pair.score - target) < Math.abs(best.score - target)) best = pair;
		}
		if (!best) break;
		picked.add(best);
		for (const note of [best.a, best.b]) uses.set(note, (uses.get(note) ?? 0) + 1);
	}
	const side = ({ path, text, hash }) => ({ name: basename(path, '.md'), text, hash });
	return shuffle([...picked].map(({ a, b }) => ({ notes: shuffle([side(a), side(b)]), similar: null })));
}

function shuffle(items) {
	for (let i = items.length - 1; i > 0; i--) {
		const j = randomInt(i + 1);
		[items[i], items[j]] = [items[j], items[i]];
	}
	return items;
}

// --- Marking ---

async function markPairs(pairs) {
	const first = pairs.findIndex((pair) => pair.similar === null);
	if (first === -1) return;
	console.log('\nMark each pair: are the two notes similar in meaning, so that seeing one would help you place the other?');
	let i = first;
	let full = false;
	while (i < pairs.length) {
		const pair = pairs[i];
		console.log(`\n${'='.repeat(72)}\nPair ${i + 1} of ${pairs.length}`);
		for (const [side, note] of pair.notes.entries()) {
			// Without the note's ID, as nearby IDs would hint at the answer.
			const lines = note.text.split('\n');
			const shown = full ? lines : lines.slice(0, PREVIEW_LINES);
			console.log(`\n--- Note ${side + 1} ---\n${shown.join('\n')}`);
			if (shown.length < lines.length) console.log(`[${lines.length - shown.length} more lines: m to show]`);
		}
		const answer = await ask('\nSimilar? y = yes, n = no, m = show in full, b = back, q = stop for now: ');
		if (answer === 'q') fail('Marks saved. Run it again to carry on.');
		full = answer === 'm';
		if (answer === 'b') i = Math.max(i - 1, 0);
		if (answer !== 'y' && answer !== 'n') continue;
		pair.similar = answer === 'y';
		save(PAIRS_FILE, pairs);
		i++;
	}
}

// --- Results ---

const round = (score) => Math.round(score * 1000) / 1000;

/** Lines midway between neighbouring scores, with the width of the gap each sits in. */
function candidateLines(scored) {
	return scored.slice(1).map((pair, i) => ({
		line: round((scored[i].score + pair.score) / 2),
		gap: scored[i].score - pair.score,
	}));
}

/** How a line splits the marked pairs. */
function split(scored, line) {
	const count = (above, similar) => scored.filter((p) => p.score >= line === above && p.similar === similar).length;
	return {
		similarAbove: count(true, true),
		otherAbove: count(true, false),
		similarBelow: count(false, true),
		otherBelow: count(false, false),
	};
}

/** The line with the best average of similar pairs kept and other pairs left out. Ties go to the widest gap. */
function suggestCutoff(scored) {
	const quality = ({ line }) => {
		const s = split(scored, line);
		return s.similarAbove / (s.similarAbove + s.similarBelow) + s.otherBelow / (s.otherAbove + s.otherBelow);
	};
	return candidateLines(scored)
		.map((candidate) => ({ ...candidate, quality: quality(candidate) }))
		.sort((x, y) => y.quality - x.quality || y.gap - x.gap)[0].line;
}

/** The lowest line that is nearly always right, or the middle similar pair if the cutoff already is. */
function suggestStrong(scored, cutoff) {
	const nearlyAlwaysRight = (line) => {
		const { similarAbove, otherAbove } = split(scored, line);
		return similarAbove > 0 && similarAbove / (similarAbove + otherAbove) >= STRONG_SHARE;
	};
	const above = candidateLines(scored).map((c) => c.line).filter((line) => line > cutoff && nearlyAlwaysRight(line));
	if (!nearlyAlwaysRight(cutoff) && above.length > 0) return Math.min(...above);
	const similar = scored.filter((p) => p.similar && p.score >= cutoff);
	return round(similar[Math.floor(similar.length / 2)].score);
}

/** The chance that a similar pair scores higher than one that isn't. 1 is perfect, 0.5 is guessing. */
function rankingQuality(scored) {
	const similar = scored.filter((p) => p.similar);
	const others = scored.filter((p) => !p.similar);
	const wins = similar.flatMap((s) => others.map((o) => (s.score > o.score ? 1 : s.score === o.score ? 0.5 : 0)));
	return wins.reduce((sum, win) => sum + win, 0) / wins.length;
}

function report(pairs, embeddings) {
	const scored = pairs
		.map((pair) => ({ ...pair, score: similarity(...pair.notes.map((note) => embeddings[note.hash])) }))
		.sort((x, y) => y.score - x.score);
	const similarCount = scored.filter((p) => p.similar).length;
	if (similarCount === 0 || similarCount === scored.length) {
		fail('Every pair has the same mark, so there is no line to find. Delete the trial folder to start again.');
	}
	const cutoff = numberOption('cutoff') ?? suggestCutoff(scored);
	const strong = numberOption('strong') ?? suggestStrong(scored, cutoff);
	if (strong < cutoff) fail(`The strong line (${strong}) is below the cutoff (${cutoff}).`);

	console.log('\nEvery pair, most similar first (contains note names, so keep it to yourself):\n');
	for (const { score, similar, notes } of scored) {
		const label = score >= strong ? 'strong' : score >= cutoff ? 'weak' : '-';
		console.log(`${score.toFixed(3)}  ${label.padEnd(6)}  ${similar ? 'similar' : 'no     '}  ${notes.map((n) => n.name).join('  |  ')}`);
	}

	const atCutoff = split(scored, cutoff);
	const atStrong = split(scored, strong);
	const comment = `**Similarity trial**

- Similarity cutoff: **${cutoff}**
- Strong from: **${strong}** (weak from the cutoff up to this)

How well they separate ${scored.length} marked pairs (${similarCount} similar, ${scored.length - similarCount} not):

| Score | Marked similar | Marked not similar |
| --- | --- | --- |
| Strong | ${atStrong.similarAbove} | ${atStrong.otherAbove} |
| Weak | ${atCutoff.similarAbove - atStrong.similarAbove} | ${atCutoff.otherAbove - atStrong.otherAbove} |
| Below the cutoff | ${atCutoff.similarBelow} | ${atCutoff.otherBelow} |

A similar pair scores higher than one that isn't ${(rankingQuality(scored) * 100).toFixed(0)}% of the time. Pairs were spread evenly by score, so these counts aren't what a typical search would give.

The numbers hold only for this setup: \`${MODEL}\`, no \`input_type\`, default dimension (${embeddings[scored[0].notes[0].hash].length}), cosine similarity, text as title, blank line, then body, without ID or properties, cut at ${MAX_CHARS.toLocaleString('en')} characters.
`;
	const file = join(STATE_DIR, 'comment.md');
	writeFileSync(file, comment, { mode: 0o600 });
	console.log(`\n${'='.repeat(72)}\n${comment}\nThis comment holds no note names or text. To post it:\n  gh issue comment 169 --body-file ${file}`);
	console.log('To try other numbers, run again with --cutoff and --strong.');
}

function numberOption(name) {
	if (options[name] === undefined) return null;
	const value = Number(options[name]);
	if (options[name].trim() === '' || !(value >= -1 && value <= 1)) fail(`--${name} must be a number from -1 to 1.`);
	return value;
}

// --- Helpers ---

const terminal = createInterface({ input: process.stdin });
const lines = terminal[Symbol.asyncIterator]();

async function ask(question) {
	process.stdout.write(question);
	const { value, done } = await lines.next();
	if (done) fail('\nStopped.');
	return value.trim().toLowerCase();
}

function fail(message) {
	console.log(message);
	process.exit(1);
}

function load(file) {
	return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
}

/** Writes beside the file, then swaps it in, so that stopping midway can't leave it broken. */
function save(file, data) {
	writeFileSync(`${file}.tmp`, JSON.stringify(data), { mode: 0o600 });
	renameSync(`${file}.tmp`, file);
}

// --- Run ---

mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 });
const embeddings = load(EMBEDDINGS_FILE) ?? {};
let pairs = load(PAIRS_FILE);
if (!pairs) {
	const notes = collectNotes();
	await embedMissing(notes, embeddings);
	pairs = pickPairs(notes, embeddings);
	save(PAIRS_FILE, pairs);
}
await markPairs(pairs);
report(pairs, embeddings);
terminal.close();
