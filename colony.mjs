/**
 * Run a colony and report what it cost.
 *
 *   node colony.mjs                              run; ask for what it needs
 *   node colony.mjs --answer covers.size=gumroad answer, store, run
 *   node colony.mjs --forget covers.size         throw one decision away
 *
 * Answers live in decided.json and are inherited by every future run. That file
 * is the point of the whole thing: it is fuel already eaten, kept. Delete it and
 * the colony gets hungry again.
 *
 * Exit 0 only when every cell finished or was already done. Dormant is not a
 * failure -- it is the colony correctly waiting for fuel rather than guessing --
 * so it exits 2, which is distinguishable from both success and breakage.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BAD, colony, live, metabolism, seed, walk } from './cell.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const STORE = resolve(here, 'decided.json');

const load = () => (existsSync(STORE) ? JSON.parse(readFileSync(STORE, 'utf8')) : {});
const save = (d) => writeFileSync(STORE, `${JSON.stringify(d, null, 2)}\n`);

const args = process.argv.slice(2);
// Which genome, and the root's arg from a JSON file: covers with no arg unless named (25 Nov 2026: the tree genome).
const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const GENOME = flag('--genome') || 'covers';
const { genome } = await import(`./genome/${GENOME}.mjs`);
const ARG = flag('--arg') ? JSON.parse(readFileSync(flag('--arg'), 'utf8')) : {};
const decided = load();

// Fuel eaten by THIS run: decisions the person made just now. Answers already
// in the store cost nothing today -- they were paid for on the day they were
// given, and everything descended from them runs free forever after.
let eaten = 0;

for (let i = 0; i < args.length; i += 1) {
  if (args[i] === '--answer' && args[i + 1]) {
    const [k, ...rest] = args[i + 1].split('=');
    const fresh = !(k in decided);
    // Stamped, because an answer with no date cannot decay -- and an answer
    // that cannot decay is a fact claimed permanent by a person who only meant
    // it on a Tuesday.
    decided[k] = { value: rest.join('='), at: Date.now() };
    save(decided);
    if (fresh) eaten += 1;
    console.log(`  remembered  ${k} = ${decided[k].value}`);
  }
  if (args[i] === '--forget' && args[i + 1]) {
    delete decided[args[i + 1]];
    save(decided);
    console.log(`  forgot      ${args[i + 1]}`);
  }
}

const MARK = {
  differentiated: 'built',
  quiescent: 'have ',
  divided: 'grew ',
  dormant: 'sleep',
  arrested: 'STOP ',
  incomplete: 'PART ',
  apoptosis: 'DIED ',
  senescent: 'OLD  ',
  inhibited: 'dup  ',
  starved: 'FULL ',
  barren: 'NULL ',
  unknown: '???? ',
};

const col = colony({ cap: 256, decided });
col.atp = eaten;
const before = Date.now();

// Unwrap the stored answers before they go into the strain. The store holds
// { value, at } so answers can decay; a gene wants the value. Handing over the
// wrapper made the root check compare an object to a string, fail, and divide
// for nothing -- then the children fixed the strain on their way past, so it
// self-corrected one layer down and looked fine unless you ran it twice.
const strain = Object.fromEntries(
  Object.entries(decided).map(([k, v]) => [k, typeof v === 'object' && v !== null ? v.value : v]),
);
const record = await live(seed(GENOME, ARG, 4, strain), genome, col);
const took = ((Date.now() - before) / 1000).toFixed(1);

console.log('');
for (const c of walk(record)) {
  // Plain values only: an arg that holds objects (the tree's jobs) printed as [object Object].
  const plainArg = c.arg ? Object.values(c.arg).map((v) => (v && typeof v === 'object' ? v.name : v)).filter((v) => v != null) : [];
  const name = `${'  '.repeat(c.depth)}${c.gene}${plainArg.length ? ` ${plainArg.join('/')}` : ''}`;
  console.log(`  [${MARK[c.fate] ?? c.fate}] ${name.padEnd(34)} ${c.detail ?? ''}`);
}

const m = metabolism(record, col);
console.log('');
console.log(`  ${m.cells} cells, ${took}s`);
console.log(`  ${m.finished} built, ${m.quiescent} already there, ${m.dormant} asleep`);

// The only number that matters. Jobs finished per human decision eaten.
if (m.spent === 0 && m.finished > 0) {
  console.log(`  fuel: none eaten -- everything ran on decisions already stored`);
} else if (m.spent > 0) {
  console.log(`  fuel: ${m.spent} decision${m.spent === 1 ? '' : 's'} eaten, ${m.finished} jobs done -- yield ${m.yield.toFixed(1)}x`);
}

if (col.asked.length) {
  // One interruption, everything at once. Asking these one at a time as they
  // came up would have cost the same person the same answers at ten times the
  // price, and that price is the only real cost in this system.
  console.log(`\n  Needs you (${col.asked.length}) — nothing below ran, and nothing guessed:\n`);
  const seen = new Set();
  for (const q of col.asked) {
    if (seen.has(q.id)) continue;
    seen.add(q.id);
    console.log(`    ${q.ask}`);
    console.log(`      ${q.why}`);
    if (q.options) console.log(`      options: ${q.options.join(' | ')}`);
    console.log(`      answer with:  node colony.mjs --answer ${q.id}=${q.options?.[0] ?? '...'}\n`);
  }
}

if (m.broken.length) {
  console.log(`\n  Broken (${m.broken.length}):\n`);
  for (const b of m.broken) console.log(`    ${b.gene} ${JSON.stringify(b.arg)} — ${b.fate}: ${b.detail}`);
}

// Leave a machine-readable record of what this run actually did, so anything
// wrapping the colony reports the truth rather than inferring it from wall
// time. A caller that guesses at the outcome will eventually guess flatteringly.
writeFileSync(resolve(here, 'last-run.json'), `${JSON.stringify({
  finished: m.finished, quiescent: m.quiescent, dormant: m.dormant,
  broken: m.broken.length, spent: m.spent, seconds: Number(took),
}, null, 2)}\n`);

process.exit(m.broken.length ? 1 : m.dormant ? 2 : 0);
