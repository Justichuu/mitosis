/**
 * One genome: a tree of bots, squared. Self-replicating, overlapping, mutant.
 *
 * His words, 25 Nov 2026 12:04 EST: "Self replicating models / bots run through shiva or not please", "Tree^2",
 * "Use what I already have always", "Overlapping trees that don't give a fuck", "A mutant tree", "A tree that fucks
 * itself but for the better". Built only from what was here: this engine (cell.mjs: every limit), ChuuWork's door
 * (bots.say, counted by bot_measurements), Shiva's picker (shiva_arms.choose) and Shiva's record (blood.carry).
 *
 *   tree     root, a progenitor. Lays `roots` branches per open job, each with its own seed. Branches never read
 *            each other (the hive's guard against groupthink), so trees overlap and do not care.
 *   branch   a worker. Its seed is its mutation: Shiva's picker draws an arm from the record with that seed. It asks
 *            once, writes its own answer file (contact inhibition: no two lineages share a file), and faces it by
 *            the job's own check. The face goes into Shiva's record, so every later draw leans toward arms that
 *            passed: the tree improves itself by what it records, never by what a bot says about itself.
 *            A branch is a worker, and workers never divide (cell.mjs); a failed one arrests.
 *   tree^2   each tree also lays a child tree, the next generation, seeded one on: it draws from the record its
 *            parent's branches just wrote. Generations end at the telomere.
 *
 * A job: { name, prompt, and one hand-written check: equals | contains | cmd }. A job with no check is refused:
 * "A model may propose a split. A model may never author a check." (README)
 *
 *   node colony.mjs --genome tree --arg jobs.json
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
// ChuuWork sits beside mitosis in local/working; CHUUWORK_ROOT names it anywhere else.
const CHUUWORK = process.env.CHUUWORK_ROOT || resolve(here, '..', '..', 'chuuwork');
const PYTHON = process.env.PYTHON || 'python';
export const OUT = resolve(here, '..', 'out', 'tree');

export const QUESTIONS = [];   // a tree eats no decisions: its jobs come with their checks

const door = (args, input = '') => execFileSync(PYTHON, ['-m', 'chuuworkkit.tree_door', ...args],
  { cwd: CHUUWORK, input, encoding: 'utf8', timeout: 15 * 60 * 1000 });
const plain = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const answerFile = (job, seed) => resolve(OUT, job.name, `${seed}.txt`);

/** The job's own check on one answer file. Never a bot's word. */
export function passes(job, file) {
  if (!existsSync(file)) return { ok: false, detail: 'no answer yet' };
  const said = readFileSync(file, 'utf8');
  if (job.equals !== undefined) {
    return { ok: plain(said) === plain(job.equals), detail: `wanted ${job.equals}; said ${said.trim().slice(0, 60)}` };
  }
  if (job.contains) {
    const missing = job.contains.filter((w) => !plain(said).includes(plain(w)));
    return { ok: !missing.length, detail: missing.length ? `missing ${missing.join(', ')}` : 'every part present' };
  }
  if (job.cmd) {
    try {
      execFileSync(job.cmd[0], [...job.cmd.slice(1), file], { stdio: 'pipe' });
      return { ok: true, detail: 'its check exited 0' };
    } catch (e) {
      return { ok: false, detail: `its check exited ${e.status}` };
    }
  }
  return { ok: false, detail: 'refused: this job has no check, and a model may never author one' };
}

/** A job is answered when any branch's file passes its check. */
const answered = (job) => existsSync(resolve(OUT, job.name)) && readdirSync(resolve(OUT, job.name))
  .some((f) => passes(job, resolve(OUT, job.name, f)).ok);

export const genome = {
  tree: {
    check(dna) {
      const open = dna.arg.jobs.filter((j) => !answered(j));
      return { ok: !open.length, detail: open.length ? `${open.length} of ${dna.arg.jobs.length} jobs open` : 'every job answered' };
    },
    split(dna) {
      // Tree squared: the branches for each open job, then a child tree, the next generation with a mutated seed. It
      // runs after the branches (cell.mjs lives daughters in turn), so its draws read the faces they just recorded.
      // The telomere ends the generations; the census caps the cells.
      const { jobs, family, roots = 3, seed = 1 } = dna.arg;
      const open = jobs.filter((j) => !answered(j));
      return [...open.flatMap((job) => Array.from({ length: roots }, (_, i) => (
        { gene: 'branch', arg: { family, job, seed: seed * 1000 + i } }))),
      ...(open.length ? [{ gene: 'tree', arg: { ...dna.arg, seed: seed + 1 } }] : [])];
    },
  },
  branch: {
    check(dna) {
      return passes(dna.arg.job, answerFile(dna.arg.job, dna.arg.seed));
    },
    work(dna) {
      const { family, job, seed, arm } = dna.arg;
      const got = JSON.parse(door(['ask', family, String(seed), ...(arm ? [arm] : [])], job.prompt));
      const file = answerFile(job, seed);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, got.reply || '');
      const seen = passes(job, file);
      const face = got.reply ? (seen.ok ? '1' : '0') : 'u';
      const witness = got.reply ? `${job.name}: ${seen.detail} (the job's own check, seed ${seed})`
        : `${job.name}: no reply (${got.problem}); settle: ask again when ${got.arm || 'an arm'} answers`;
      door(['carry', family, got.arm || 'no arm', face, witness]);
      return { arm: got.arm, face };
    },
  },
};
