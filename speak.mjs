/**
 * Tell the colony what to do, in a sentence.
 *
 *   node speak.mjs "make cover images for everything"
 *   node speak.mjs "covers for etsy"
 *   node speak.mjs --explain "do the gumroad pictures"
 *
 * This is not a model, and it is not pretending to be one. It is the honest
 * observation that most of what a person says to a machine is one of about
 * twenty things, phrased forty ways, and that recognising which of the twenty
 * does not require a billion parameters or a network connection.
 *
 * What a model actually does when you say "make the cover images":
 *
 *   1. work out what you meant                <- genuinely needs language
 *   2. break it into jobs                     <- this is split()
 *   3. do the jobs                            <- this is work()
 *   4. decide whether it worked                <- this is check()
 *
 * Steps two through four are all the tokens and all the risk, and none of them
 * needs a model. Step one needs one rarely, briefly, and never again for the
 * same sentence. So the model is not the engine here. It is a translator that
 * gets called when the phrase book fails, hands over DNA, and leaves.
 *
 * Two rules govern that handover, and the second one is the important one:
 *
 *   A translation is stored. Understanding "do the gumroad pictures" is a cost
 *   paid once. The ten thousandth time, it is a dictionary lookup.
 *
 *   A MODEL MAY PROPOSE A SPLIT. A MODEL MAY NEVER AUTHOR A CHECK.
 *
 * The second is the whole safety story compressed into one line. A check is
 * the only thing standing between "I did it" and "it is done". Let the thing
 * being judged write its own judge and it will, without any intent to deceive,
 * drift toward judges that pass -- which is precisely how a cell becomes a
 * tumour: not by trying to, but by losing the part that says no.
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { colony, live, metabolism, seed, walk } from './cell.mjs';
import { genome, QUESTIONS } from './genome/covers.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const STORE = resolve(here, 'decided.json');
const LEARNED = resolve(here, 'phrases.json');
const MISSES = resolve(here, 'misses.jsonl');

/**
 * The phrase book. Each entry says: if these words are present and those are
 * not, you meant this DNA.
 *
 * Deliberately crude. A crude matcher that says "I do not know, tell me" beats
 * a clever one that confidently picks the wrong job, because the failure modes
 * are not symmetric -- one costs a sentence, the other costs whatever the wrong
 * job touched.
 */
const BOOK = [
  {
    intent: 'build the cover images',
    triggers: ['cover', 'thumbnail', 'artwork', 'picture', 'pic', 'image', 'photo'],
    dna: { gene: 'covers', arg: {} },
    // Words that further narrow it, once the intent is known.
    tunes: [
      { words: ['etsy'], set: { 'covers.size': 'etsy' } },
      { words: ['gumroad'], set: { 'covers.size': 'gumroad' } },
      { words: ['both', 'everything', 'all'], set: { 'covers.size': 'both' } },
    ],
  },
];

const words = (s) => s.toLowerCase().match(/[a-z0-9]+/g) ?? [];

/**
 * The language problem, and why it is smaller than it looks.
 *
 * A word list cannot track a living language. New slang, other languages, a
 * person's own idiom drifting over years -- no fixed table survives that, and
 * pretending otherwise would just move the failure somewhere harder to see.
 *
 * But the job here is not to understand language. It is to pick one of N, where
 * N is the number of things the colony can actually do. N is small, finite, and
 * known in advance. Classification into ten buckets does not need a model; it
 * needs to be robust to the ways one person says ten things.
 *
 * So this is a ladder, cheapest rung first, and every answer found on an
 * expensive rung is written down so the same sentence lands on a free rung
 * forever after. Traffic migrates downward. That is the whole trick.
 *
 *   1. exact phrase, already learned          free      <- implemented
 *   2. stem, so pic/pics/picture/pictures      free      <- implemented
 *   3. edit distance, so typos survive         free      <- implemented
 *   4. static word vectors, offline table      free      <- not built; see below
 *   5. ask the person                          1 fuel, stored forever
 *   6. ask a model                             money, stored forever
 *
 * Rung 4 is the honest answer to "words I never listed". A frozen word-vector
 * table -- GloVe or fastText, a few tens of megabytes -- makes "artwork" close
 * to "images" with a dot product, no inference, no network, no GPU, no running
 * cost at all. It is a lookup table. It is also frozen, which is fine: language
 * drifts on a scale of years, so the fix is replacing the file occasionally,
 * not running a model constantly. The vocabulary has a half-life too.
 *
 * Rung 6 is not removed, it is demoted. A model is allowed to say what an
 * unfamiliar sentence meant, once, and the answer is kept. Cost per phrase
 * tends to zero. And it still may not write a check.
 */

/** Crude suffix stripping. Not linguistics -- just enough to collapse plurals. */
function stem(w) {
  for (const suffix of ['ing', 'ies', 'es', 'ed', 's']) {
    if (w.length > suffix.length + 2 && w.endsWith(suffix)) {
      return suffix === 'ies' ? `${w.slice(0, -3)}y` : w.slice(0, -suffix.length);
    }
  }
  return w;
}

/** Levenshtein, capped. Beyond two edits it is a different word, not a typo. */
function near(a, b, max = 2) {
  if (Math.abs(a.length - b.length) > max) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    if (Math.min(...row) > max) return false;
    prev = row;
  }
  return prev[b.length] <= max;
}

/** Does this sentence contain this trigger, allowing for inflection and typos? */
function has(said, trigger) {
  const t = stem(trigger);
  for (const w of said) {
    if (w === trigger) return 1;            // exact
    if (stem(w) === t) return 0.9;          // inflected
    // Compare stems too, so a typo in a plural still lands: "coevrs" is two
    // edits from "cover" only after the s comes off.
    if (w.length > 4 && (near(w, trigger) || near(stem(w), t))) return 0.6;
  }
  return 0;
}

/**
 * Resolve a sentence to DNA, or to nothing. `any` is a list of groups; a match
 * requires at least one word from every group, which is a cheap way of saying
 * "cover" and "image" without caring about order or the words in between.
 */
/**
 * Rung zero: the unilanguage, spoken directly.
 *
 *   covers
 *   covers covers.size=etsy
 *
 * One canonical language that every other language translates INTO, rather than
 * a machine that tries to keep up with every language there is. It is small,
 * because it only has to name what the colony can do. It is stable, because it
 * is defined by capability rather than by culture, and capabilities change on
 * the scale of commits instead of the scale of slang. And unlike English, a
 * sentence in it is decidably valid or invalid.
 *
 * It is also not a new invention: it is the DNA. Which means English is not
 * built into this system at any level -- it is one dictionary pointing at the
 * unilanguage, and a Spanish one, an emoji one, or a voice one would sit beside
 * it without the engine learning a single word.
 */
function unilanguage(said, known) {
  const parts = said.trim().split(/\s+/);
  const gene = parts[0];
  if (!known.has(gene)) return null;
  const set = {};
  const arg = {};
  for (const p of parts.slice(1)) {
    const [k, v] = p.split('=');
    if (v === undefined) continue;
    // A dotted key is a decision; a bare key is an argument to this cell.
    if (k.includes('.')) set[k] = v;
    else arg[k] = v;
  }
  return { gene, arg, set, intent: `${gene} (spoken directly)`, how: 'unilanguage' };
}

function understand(said) {
  const w = words(said);
  const learned = existsSync(LEARNED) ? JSON.parse(readFileSync(LEARNED, 'utf8')) : {};

  // Rung 0. No translation, no ambiguity, nothing to get wrong.
  const direct = unilanguage(said, new Set(Object.keys(genome)));
  if (direct) return direct;

  // Rung 1. Already translated once -- the whole reason translation is cheap.
  const key = w.slice().sort().join(' ');
  if (learned[key]) return { ...learned[key], how: 'remembered' };

  // Rungs 2 and 3. Score every intent, then insist on a clear winner. A tie is
  // not a decision to make on someone's behalf -- it is exactly the moment to
  // ask, and asking is cheap here because the answer is kept.
  const scored = BOOK
    .map((entry) => ({ entry, hits: entry.triggers.reduce((sum, t) => sum + has(w, t), 0) }))
    .filter((s) => s.hits > 0)
    .sort((a, b) => b.hits - a.hits);

  if (!scored.length) return null;
  if (scored.length > 1 && scored[0].hits === scored[1].hits) {
    return { ambiguous: scored.map((s) => s.entry.intent) };
  }

  const entry = scored[0].entry;
  const set = {};
  for (const t of entry.tunes ?? []) {
    if (t.words.some((x) => has(w, x))) Object.assign(set, t.set);
  }
  return { ...entry.dna, intent: entry.intent, set, how: 'phrase book', key };
}

function remember(key, dna) {
  const learned = existsSync(LEARNED) ? JSON.parse(readFileSync(LEARNED, 'utf8')) : {};
  learned[key] = dna;
  writeFileSync(LEARNED, `${JSON.stringify(learned, null, 2)}\n`);
}

// ---------------------------------------------------------------------------

const argv = process.argv.slice(2);
const explain = argv.includes('--explain');
// Rung 5, made usable. One correction, stored forever, and the same sentence is
// free from then on. This is how the book fits one person instead of everyone.
const meansAt = argv.indexOf('--means');
const means = meansAt >= 0 ? argv[meansAt + 1] : null;
const said = argv.filter((a, i) => !a.startsWith('--') && (meansAt < 0 || i !== meansAt + 1)).join(' ');

if (!said) {
  console.log('\n  say something:  node speak.mjs "make the cover images for etsy"\n');
  console.log('  it knows how to:');
  for (const e of BOOK) console.log(`    - ${e.intent}`);
  process.exit(64);
}

if (means) {
  const key = words(said).sort().join(' ');
  const entry = BOOK.find((e) => e.dna.gene === means || e.intent === means);
  if (!entry) {
    console.log(`\n  I have no job called "${means}". Nothing learned.\n`);
    process.exit(65);
  }
  remember(key, { gene: entry.dna.gene, arg: entry.dna.arg, intent: entry.intent, set: {} });
  console.log(`\n  learned: "${said}" means ${entry.intent}`);
  console.log('  that cost one decision, once. It is free from now on.\n');
}

const got = understand(said);

if (got?.ambiguous) {
  console.log(`\n  "${said}" could mean either of these, and I will not pick for you:\n`);
  for (const a of got.ambiguous) console.log(`    - ${a}`);
  console.log('\n  Nothing ran.\n');
  process.exit(65);
}

if (!got) {
  // The honest failure. It does not guess and it does not quietly do the
  // nearest thing -- it says what it can do and stops.
  //
  // Which is the one move a Cleverbot cannot make. That kind of system has an
  // infinite output space, so it must answer everything, so it answers wrongly
  // and fluently. This has N outputs. Infinitely many things can be said; only
  // N can be meant. It does not have to predict what somebody will say next --
  // it only has to notice when a sentence is outside a coverage that is finite
  // and written down, and that is decidable.
  //
  // But the miss still matters, because it is one of two things and they need
  // opposite responses:
  //
  //   a new way of saying a known job    -> teach it once, --means, free after
  //   a job that does not exist yet      -> WRITE A GENE. No amount of language
  //                                         handling substitutes for one, and a
  //                                         model asked to cover this gap would
  //                                         confidently pretend instead.
  //
  // So every miss is logged. That log is the most valuable file here: it is a
  // demand signal, in the person's own words, for what the colony should learn to do.
  appendFileSync(MISSES, `${JSON.stringify({ at: new Date().toISOString(), said })}\n`);

  console.log(`\n  I do not understand "${said}".\n`);
  console.log('  What I can do:');
  for (const e of BOOK) console.log(`    - ${e.intent}`);
  console.log('\n  Nothing ran. Nothing was guessed at. Written down in misses.jsonl.');
  console.log(`  If it is one of the above said differently:  node speak.mjs "${said}" --means <job>`);
  console.log('  If it is not, that is a gene nobody has written yet.\n');
  process.exit(65);
}

console.log(`\n  heard: ${said}`);
console.log(`  meant: ${got.intent ?? got.gene}  (${got.how})`);
if (Object.keys(got.set ?? {}).length) {
  for (const [k, v] of Object.entries(got.set)) console.log(`  with:  ${k} = ${v}`);
}

if (explain) {
  console.log('\n  --explain, so nothing ran.\n');
  process.exit(0);
}

// A tuning named in the sentence IS a decision, made by the person, right now.
// Store it like any other: said once, inherited forever.
const decided = existsSync(STORE) ? JSON.parse(readFileSync(STORE, 'utf8')) : {};
let eaten = 0;
for (const [k, v] of Object.entries(got.set ?? {})) {
  const rec = decided[k];
  const was = typeof rec === 'object' && rec !== null ? rec.value : rec;
  if (was !== v) {
    decided[k] = { value: v, at: Date.now() };
    eaten += 1;
  }
}
if (eaten) writeFileSync(STORE, `${JSON.stringify(decided, null, 2)}\n`);
if (got.key) remember(got.key, { gene: got.gene, arg: got.arg, intent: got.intent, set: got.set });

const strain = Object.fromEntries(
  Object.entries(decided).map(([k, v]) => [k, typeof v === 'object' && v !== null ? v.value : v]),
);

const col = colony({ cap: 256, decided, vocabulary: new Set(QUESTIONS) });
col.atp = eaten;

const record = await live(seed(got.gene, got.arg, 4, strain), genome, col);
const m = metabolism(record, col);

console.log('');
for (const c of walk(record)) {
  const label = `${'  '.repeat(c.depth)}${c.gene}${Object.keys(c.arg ?? {}).length ? ` ${Object.values(c.arg).join('/')}` : ''}`;
  console.log(`  [${c.fate.slice(0, 5).padEnd(5)}] ${label.padEnd(34)} ${c.detail ?? ''}`);
}

console.log(`\n  ${m.finished} built, ${m.quiescent} already there, ${m.dormant} asleep`);
console.log(m.spent ? `  fuel: ${m.spent} eaten, yield ${m.yield.toFixed(1)}x` : '  fuel: none eaten');

if (col.asked.length) {
  console.log(`\n  Needs you (${col.asked.length}):`);
  for (const q of col.asked) console.log(`    ${q.ask}  [${q.options?.join(' | ') ?? 'open'}]`);
  console.log('    say it in the sentence, or:  node colony.mjs --answer <id>=<value>');
}
if (col.confirm.length) {
  console.log(`\n  Worth confirming when convenient (not blocking):`);
  for (const c of col.confirm) console.log(`    ${c.ask} — you said "${c.was}" ${Math.round(c.ages)} half-lives ago`);
}
if (m.broken.length) {
  console.log(`\n  Broken (${m.broken.length}):`);
  for (const b of m.broken) console.log(`    ${b.gene} — ${b.fate}: ${b.detail}`);
}
console.log('');
process.exit(m.broken.length ? 1 : m.dormant ? 2 : 0);
