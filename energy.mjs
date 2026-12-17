/**
 * What the colony actually cost, in joules.
 *
 *   node energy.mjs "make the covers"
 *
 * Every figure here is an estimate and every assumption is named, because an
 * energy claim with hidden assumptions is worse than no energy claim -- it is
 * a number that feels checked and is not.
 *
 * Three accounts are kept, and the third is the only one that matters:
 *
 *   FINGERS   mechanical work in the keystrokes that issued the command.
 *             ~0.6 N actuation over ~4 mm of travel is about 2 mJ per key.
 *             A piezo harvester recovers maybe 10-20% of that in this regime.
 *
 *   MACHINE   wall time x assumed package draw. Crude, and honest about it:
 *             a real figure needs a wall meter, and this is not one.
 *
 *   THE PERSON NOT DOING IT
 *             the same work by hand, at roughly 100 W of whole-body power.
 *             This is the account that decides whether any of this was worth
 *             building, and it is the one nobody writes down.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OUT } from './genome/covers.mjs';

const here = dirname(fileURLToPath(import.meta.url));

// Assumptions, stated so they can be argued with rather than inherited.
const J_PER_KEYSTROKE = 0.0024;   // 0.6 N x 4 mm
const HARVEST = 0.15;             // piezo, optimistic
const PACKAGE_W = 45;             // desktop under this load, guessed not measured
const HUMAN_W = 100;              // whole body, awake, working
const BY_HAND_MIN_PER_CARD = 5;   // open editor, type, export, name the file

const said = process.argv.slice(2).join(' ') || 'make the covers';

const t0 = Date.now();
try {
  execFileSync(process.execPath, [resolve(here, 'colony.mjs')], { stdio: 'pipe', timeout: 600000 });
} catch { /* the colony reports its own failures; this file only times it */ }
const seconds = (Date.now() - t0) / 1000;

// Count what is actually there. Hard-coding this number was wrong once already
// tonight -- the decision had quietly narrowed to one shelf and the accounting
// went on claiming both. A figure you did not go and look at is a guess wearing
// a decimal point.
// No out/ yet (the colony slept on a question) means no cards, not a crash.
const CARDS = existsSync(OUT) ? readdirSync(OUT).filter((f) => f.endsWith('.png')).length : 0;

const fingers = said.length * J_PER_KEYSTROKE;
const harvested = fingers * HARVEST;
const machine = seconds * PACKAGE_W;
const byHand = (BY_HAND_MIN_PER_CARD * CARDS * 60) * HUMAN_W;

const j = (x) => (x >= 1000 ? `${(x / 1000).toFixed(1)} kJ` : `${x.toFixed(2)} J`);

console.log(`\n  "${said}"  (${said.length} keystrokes, ${seconds.toFixed(1)}s)\n`);
console.log(`  your fingers put in       ${j(fingers)}`);
console.log(`  a harvester would catch   ${j(harvested)}   (${HARVEST * 100}% of it)`);
console.log(`  the machine spent         ${j(machine)}   (assumed ${PACKAGE_W} W, not measured)`);
console.log(`  you, doing it by hand     ${j(byHand)}   (${BY_HAND_MIN_PER_CARD} min x ${CARDS} cards at ${HUMAN_W} W)\n`);

console.log(`  harvesting your typing covers ${((harvested / machine) * 100).toFixed(4)}% of the run.`);
console.log(`  the run cost ${(byHand / machine).toFixed(0)}x less than you doing it.\n`);

// The conclusion the numbers actually support, which is not the one the idea
// started with. Harvesting a person is a rounding error on a rounding error.
// Not spending the person at all is a four-order-of-magnitude win. Same
// insight as the fuel rule, arrived at from the other end: the expensive thing
// in this system was never the electricity.
console.log('  Harvesting the human is noise. Not spending the human is everything.\n');
