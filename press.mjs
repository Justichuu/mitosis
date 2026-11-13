/**
 * One key. The dumbest possible interface, on purpose.
 *
 *   node press.mjs
 *
 * A decision is not a generator, it is a gate. Your nerve impulse does not
 * power your arm -- it releases ATP already sitting in the muscle. The signal
 * carries almost nothing; what matters is the ratio between what it carries and
 * what it lets go.
 *
 * A keypress delivers about 2.4 mJ. Landauer's floor for erasing one bit at
 * room temperature is kT ln2, about 2.9e-21 J. So one dumb press carries enough
 * energy, thermodynamically, to fund on the order of 1e18 bit erasures. Real
 * silicon is roughly a billion times off that floor, which still leaves a
 * couple of billion operations per press. The energy was never the problem.
 *
 * So this is the honest interface for a decision: press a key, release the
 * work. No sentence to compose, no command to remember, nothing to type
 * correctly. The colony already knows what it is for -- the only thing missing
 * was a human saying go, and saying go is one bit.
 *
 * What each key means:
 *
 *   space / enter    run. do whatever is not yet done.
 *   c                what would you ask me? (costs nothing, changes nothing)
 *   q                leave
 *
 * Everything the colony does is still gated on its own checkpoint. A press
 * releases work; it does not certify it. Those are different jobs and the
 * second one belongs to check().
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const STORE = resolve(here, 'decided.json');
const RESULT = resolve(here, 'last-run.json');

// kT ln2 at 300 K -- the thermodynamic floor for erasing one bit.
const LANDAUER = 1.380649e-23 * 300 * Math.LN2;
const PRESS_J = 0.0024;

function banner() {
  console.log('\n  mitosis — one press.\n');
  console.log(`  a keypress carries ${PRESS_J * 1000} mJ.`);
  console.log(`  Landauer's floor is ${LANDAUER.toExponential(1)} J per bit erased.`);
  console.log(`  so one press funds ~${(PRESS_J / LANDAUER).toExponential(0)} bit erasures at the floor,`);
  console.log('  and a couple of billion on real silicon. it was never the energy.\n');
  console.log('  [space] run   [c] what would you ask me   [q] leave\n');
}

function run(args = []) {
  return new Promise((done) => {
    const child = spawn('node', [resolve(here, 'colony.mjs'), ...args], { stdio: 'inherit' });
    child.on('close', done);
  });
}

banner();

if (!process.stdin.isTTY) {
  // No terminal to read a key from. Say so rather than hanging forever looking
  // like it is working.
  console.log('  not a terminal, so there is no key to press. run it from a real one.\n');
  process.exit(64);
}

process.stdin.setRawMode(true);
process.stdin.resume();
process.stdin.setEncoding('utf8');

let busy = false;

process.stdin.on('data', async (key) => {
  if (busy) return;

  if (key === 'q' || key === '') {
    console.log('\n  nothing was left running.\n');
    process.exit(0);
  }

  if (key === 'c') {
    busy = true;
    // Ask what it would ask, without it asking. Costs nothing and changes
    // nothing -- reading the questions is not answering them.
    //
    // It must be asked in the state it would actually run in, though. Built
    // without the stored decisions it reports needing fuel it was already
    // given, which is a false alarm about an open question that is closed --
    // the same failure as a green tick on unfinished work, pointing the other
    // way. Both are the report disagreeing with reality.
    const { colony, live, seed } = await import('./cell.mjs');
    const { genome, QUESTIONS } = await import('./genome/covers.mjs');
    const decided = existsSync(STORE) ? JSON.parse(readFileSync(STORE, 'utf8')) : {};
    const strain = Object.fromEntries(
      Object.entries(decided).map(([k, v]) => [k, typeof v === 'object' && v !== null ? v.value : v]),
    );
    const col = colony({ cap: 256, decided, vocabulary: new Set(QUESTIONS) });
    await live(seed('covers', {}, 4, strain), genome, col);
    console.log(col.asked.length
      ? `\n  it would ask you ${col.asked.length}:`
      : '\n  it would ask you nothing. everything it needs, it has been told.');
    for (const q of col.asked) console.log(`    ${q.ask}  [${q.options?.join(' | ') ?? 'open'}]`);
    console.log('');
    busy = false;
    return;
  }

  if (key === ' ' || key === '\r' || key === '\n') {
    busy = true;
    const t0 = Date.now();
    await run();
    const s = (Date.now() - t0) / 1000;
    // The ratio that the whole idea rests on: what the press carried, against
    // what the press released.
    const released = s * 45;

    // Amplification only means something when something was released. Quoting a
    // ratio for a run that built nothing measures node starting up and calls it
    // leverage. Read what the colony says it did rather than inferring it from
    // the clock -- a caller that guesses the outcome guesses in its own favour.
    const ran = existsSync(RESULT) ? JSON.parse(readFileSync(RESULT, 'utf8')) : null;

    if (ran?.finished > 0) {
      console.log(`  that press carried ${(PRESS_J * 1000).toFixed(1)} mJ and released ${released.toFixed(0)} J`);
      console.log(`  across ${ran.finished} job${ran.finished === 1 ? '' : 's'} — amplification ${(released / PRESS_J).toExponential(1)}x.\n`);
    } else if (ran?.dormant > 0) {
      console.log(`  that press released nothing. ${ran.dormant} cell${ran.dormant === 1 ? '' : 's'} waiting on you, not on power.\n`);
    } else {
      console.log('  that press released nothing — there was nothing to do.');
      console.log(`  the ${released.toFixed(0)} J was node starting up, and that is not leverage.\n`);
    }
    console.log('  [space] again   [c] what would you ask me   [q] leave\n');
    busy = false;
  }
});
