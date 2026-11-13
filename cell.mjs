/**
 * mitosis -- builders that reproduce, and the two rules that keep them honest.
 *
 * A cell carries DNA, does one tiny job, and may make copies of itself. On its
 * own that is also how you get a fork bomb, a runaway bill, or a directory full
 * of confident garbage. Biology had this problem first, so the safeties here
 * are borrowed rather than invented.
 *
 * ---------------------------------------------------------------------------
 * RULE ONE -- reproduction is a reward for verification, never a substitute.
 * ---------------------------------------------------------------------------
 *
 *   Checkpoint      A cell may not divide until its work is verified. The check
 *                   must have FAILED before the work and PASSED after. Nothing
 *                   else counts as done. A cell that cannot show that pair
 *                   arrests: it reports, it dies, it has no children.
 *
 *   Telomere        Every division shortens a counter carried IN the DNA. At
 *                   zero, no more division, ever. The limit travels with the
 *                   lineage rather than being policed from outside, so a
 *                   daughter cannot vote itself more depth.
 *
 *   Census cap      Fixed nutrient budget. Spent, and further cells starve
 *                   rather than run. Telomere bounds depth; this bounds count.
 *
 *   Contact         Two lineages may not claim the same job. This is what stops
 *   inhibition      one file being written twice by two branches that each
 *                   thought they were first.
 *
 *   Apoptosis       A cell that throws leaves no children. Failure is terminal
 *                   for that lineage and loud in the report.
 *
 * A cell that divides without passing its checkpoint is cancer: it spends the
 * budget, fills the census, and produces nothing anybody asked for. Every fate
 * below exists so that case has a name and shows up in the report instead of
 * quietly looking like progress.
 *
 * ---------------------------------------------------------------------------
 * RULE TWO -- the fuel is human decisions, and there is very little of it.
 * ---------------------------------------------------------------------------
 *
 * Compute is not the scarce thing. Cells run on a machine already paid for,
 * doing deterministic work, costing nothing that matters. The scarce thing is a
 * person deciding something. That is the ATP here: slow to make, finite in a
 * day, and the only input the colony cannot manufacture for itself.
 *
 * So the scoreboard is not jobs done. It is JOBS DONE PER DECISION EATEN. A
 * colony that finishes forty jobs and asks forty questions has achieved nothing
 * -- it converted a person's fuel one-for-one into work they could have done
 * themselves, with extra steps and a nicer report.
 *
 * Three consequences, all enforced below rather than merely recommended:
 *
 *   1. A cell that needs a decision does not interrupt. It goes DORMANT, like a
 *      spore, and the colony collects every pending question into one batch at
 *      the end. Twelve questions asked at once cost one act of attention.
 *      Twelve questions asked twelve times cost twelve, and the second one is
 *      how software eats a life.
 *
 *   2. An answer is stored and inherited. A decision, once made, joins the
 *      strain -- the part of the DNA every descendant carries unchanged -- and
 *      no cell ever asks it again. Fuel spent here is not burned. It is stored,
 *      the way eating once carries you through a day of work.
 *
 *   3. The deterministic layer is greedy on purpose. Anything that can be
 *      settled by looking is settled by looking. Asking is the last resort, not
 *      the first, because asking is the only thing that costs.
 *
 * ---------------------------------------------------------------------------
 *
 * DNA is plain JSON, on purpose. It has to survive being copied, written down,
 * sent somewhere else, and read by something that is not this process.
 *
 *   { gene, arg, telomere, lineage, strain }
 *
 * A gene lives in a genome and supplies at most four things:
 *
 *   check(dna, colony)   observe reality. Changes nothing. -> { ok, detail }
 *   needs(dna, colony)   what decision is missing, if any. -> question | null
 *   work(dna, colony)    do the one tiny job. Optional.
 *   split(dna, colony)   propose daughter DNA. Optional.
 *
 * A gene with work is a worker: it does the job and terminally differentiates.
 * A gene with split is a progenitor: it does no work itself and is judged on
 * whether its children between them finished the job -- which the engine
 * settles by re-running the parent's own check after they are all done. A
 * division whose children did not add up is reported as incomplete, never as
 * success, because "I delegated it" is the green-tick failure with extra steps.
 */

/** Every way a cell can end. Each is a distinct thing you would want to know. */
export const FATES = {
  quiescent:      'work was already done; nothing to do, no children',
  differentiated: 'did the job, checkpoint passed, terminal by design',
  divided:        'children finished the job; parent re-check passed',
  incomplete:     'children ran but the parent check still fails',
  arrested:       'work ran, checkpoint still fails; DID NOT DIVIDE',
  dormant:        'waiting on a human decision; costs nothing until answered',
  apoptosis:      'threw; lineage ends here',
  senescent:      'telomere exhausted; division refused',
  inhibited:      'another lineage already claimed this job',
  starved:        'colony census cap reached',
  barren:         'gene has neither work nor split; cannot do anything',
  rogue:          'gene asked a question the genome never declared; refused',
  unknown:        'no such gene in this genome',
};

/** Fates that mean the colony did not finish. */
export const BAD = ['arrested', 'apoptosis', 'incomplete', 'senescent', 'starved', 'barren', 'unknown', 'rogue'];

/** The identity of a job, for contact inhibition. Same gene + same arg = same job. */
export const jobId = (dna) => `${dna.gene}:${JSON.stringify(dna.arg ?? null)}`;

export function seed(gene, arg = {}, telomere = 4, strain = {}) {
  return { gene, arg, telomere, lineage: [gene], strain };
}

const DAY = 24 * 60 * 60 * 1000;

/**
 * Fresh colony state.
 *
 * `decided` is inherited memory: every question a human has answered, keyed by
 * the question's id, stored as { value, at }. Load it from disk and the colony
 * starts already knowing everything it was ever told.
 *
 * `vocabulary` is the complete list of question ids the genome is ALLOWED to
 * ask. Without it, a gene could mint a fresh question id on every run and drain
 * a person forever -- unbounded fuel demand is the one attack this design is
 * actually vulnerable to, because every other resource here is capped. With it,
 * the total number of distinct questions the colony can ever ask is a constant
 * fixed before it runs, and an attacker with infinite patience still extracts
 * at most that many decisions.
 */
export function colony({ cap = 256, decided = {}, vocabulary = null, now = Date.now() } = {}) {
  return {
    cap,
    now,
    born: 0,
    claimed: new Set(),
    decided,             // id -> { value, at }. Inherited, asked at most once.
    vocabulary,          // Set of permitted question ids, or null for unbounded
    asked: [],           // fresh questions this run, batched into one interruption
    confirm: [],         // decayed answers worth re-checking; never blocking
    rogue: [],           // genes that tried to ask something undeclared
    atp: 0,              // decisions consumed this run
  };
}

/** An answer, and how much of it is left. */
export function recall(col, id, halflife) {
  const rec = col.decided[id];
  if (rec === undefined) return null;
  // Answers written before this file grew timestamps are still answers.
  const { value, at } = typeof rec === 'object' && rec !== null ? rec : { value: rec, at: null };
  if (!halflife || !at) return { value, at, lives: 1, stale: false };
  const ages = (col.now - at) / (halflife * DAY);
  const lives = Math.pow(0.5, ages);
  // Half gone is the point where a person's answer stops being better evidence
  // than asking them again -- but asking is expensive, so this only ever
  // suggests, never blocks. The old answer keeps working until it is replaced.
  return { value, at, lives, stale: lives < 0.5, ages };
}

/**
 * Run one cell to completion, recursively, and return the record of what it and
 * everything descended from it actually did.
 */
export async function live(dna, genome, col) {
  const id = jobId(dna);
  const at = { gene: dna.gene, arg: dna.arg, lineage: dna.lineage, id };

  if (col.born >= col.cap) return { ...at, fate: 'starved', detail: `census cap ${col.cap}` };
  col.born += 1;

  const gene = genome[dna.gene];
  if (!gene) return { ...at, fate: 'unknown', detail: dna.gene };
  if (!gene.work && !gene.split) return { ...at, fate: 'barren', detail: 'no work, no split' };

  // Observe first. This reading is half the witness, and taken after anything
  // is touched it proves nothing.
  let before;
  try {
    before = await gene.check(dna, col);
  } catch (err) {
    return { ...at, fate: 'apoptosis', detail: `check threw: ${err.message}` };
  }

  // Already true. Do not work, do not divide, do not report progress not made.
  // Most cells in a healthy colony end here on the second run, for free.
  if (before.ok) return { ...at, fate: 'quiescent', detail: before.detail, witness: { before } };

  if (col.claimed.has(id)) return { ...at, fate: 'inhibited', detail: 'claimed by another lineage' };
  col.claimed.add(id);

  // -- fuel check -----------------------------------------------------------
  // Only now, having found real work to do, is it worth asking whether a human
  // decision is missing. Asking about work that turned out to be already done
  // would be spending the one scarce thing on nothing.
  if (gene.needs) {
    let q;
    try {
      q = await gene.needs(dna, col);
    } catch (err) {
      return { ...at, fate: 'apoptosis', detail: `needs threw: ${err.message}`, witness: { before } };
    }
    if (q) {
      // A question the genome never declared is a gene inventing a new way to
      // spend a person. Refuse it. This is the only unbounded resource in the
      // system and the only one an adversary could otherwise draw on forever.
      if (col.vocabulary && !col.vocabulary.has(q.id)) {
        col.rogue.push({ id: q.id, gene: dna.gene, lineage: dna.lineage });
        return { ...at, fate: 'rogue', detail: `asked undeclared question "${q.id}"`, witness: { before } };
      }

      const known = recall(col, q.id, q.halflife);
      if (known) {
        // Answered on some earlier day. That fuel was spent once and stored;
        // this cell runs on it free, and so will every cell after it.
        dna.strain = { ...dna.strain, [q.id]: known.value };
        if (known.stale) {
          // Decayed, not dead. Worth confirming when convenient, and confirming
          // costs less than deciding -- yes or no against an existing answer,
          // not an open question. It never stops the colony.
          col.confirm.push({
            id: q.id, was: known.value, ages: known.ages, lives: known.lives,
            ask: q.ask, gene: dna.gene,
          });
        }
      } else {
        // Sleep rather than interrupt. The colony carries on with everything
        // that does not depend on this, and every dormant cell's question is
        // handed over together at the end as a single act of attention.
        col.asked.push({ ...q, gene: dna.gene, arg: dna.arg, lineage: dna.lineage });
        return { ...at, fate: 'dormant', detail: q.ask, question: q, witness: { before } };
      }
    }
  }

  // -- worker ---------------------------------------------------------------
  if (gene.work) {
    let did;
    try {
      did = await gene.work(dna, col);
    } catch (err) {
      return { ...at, fate: 'apoptosis', detail: `work threw: ${err.message}`, witness: { before } };
    }

    let after;
    try {
      after = await gene.check(dna, col);
    } catch (err) {
      return { ...at, fate: 'apoptosis', detail: `re-check threw: ${err.message}`, witness: { before } };
    }

    // The checkpoint. Failed before, passes now -- or no children. There is no
    // third branch here and there must never be one.
    if (!after.ok) return { ...at, fate: 'arrested', detail: after.detail, did, witness: { before, after } };
    return { ...at, fate: 'differentiated', detail: after.detail, did, witness: { before, after } };
  }

  // -- progenitor -----------------------------------------------------------
  if (dna.telomere <= 0) {
    return { ...at, fate: 'senescent', detail: 'no divisions left in this lineage', witness: { before } };
  }

  let proposed;
  try {
    proposed = (await gene.split(dna, col)) ?? [];
  } catch (err) {
    return { ...at, fate: 'apoptosis', detail: `split threw: ${err.message}`, witness: { before } };
  }
  if (!proposed.length) {
    // Nothing to divide into and no work of its own. The job is not done and
    // nobody is going to do it, which is worth saying out loud.
    return { ...at, fate: 'arrested', detail: 'split proposed no daughters', witness: { before } };
  }

  // Telomere shortens here and nowhere else. Daughters inherit the shortened
  // copy and the parent's strain; no path exists by which a daughter gets a
  // longer telomere, or forgets a decision its parent was told.
  const daughters = proposed.map((d) => ({
    gene: d.gene,
    arg: d.arg ?? {},
    telomere: dna.telomere - 1,
    lineage: [...dna.lineage, d.gene],
    strain: { ...dna.strain, ...(d.strain ?? {}) },
  }));

  const children = [];
  for (const d of daughters) children.push(await live(d, genome, col));

  // The coverage proof. The parent asks the same question it asked at the
  // start; if the answer is still no, the division did not finish the job no
  // matter how many children reported success individually.
  let after;
  try {
    after = await gene.check(dna, col);
  } catch (err) {
    return { ...at, fate: 'apoptosis', detail: `re-check threw: ${err.message}`, children, witness: { before } };
  }

  // Children asleep on a question are not a failure; they are the colony
  // waiting for fuel. Say so plainly rather than calling it incomplete.
  const sleeping = [...walk({ children })].filter((r) => r.fate === 'dormant').length;
  let fate = after.ok ? 'divided' : 'incomplete';
  if (!after.ok && sleeping) fate = 'dormant';

  return { ...at, fate, detail: after.detail, children, witness: { before, after } };
}

/** Walk a record tree depth-first, parents before children. */
export function* walk(record, depth = 0) {
  if (record.gene) yield { ...record, depth };
  for (const c of record.children ?? []) yield* walk(c, record.gene ? depth + 1 : depth);
}

/**
 * What the run actually cost, in the only unit that matters.
 *
 * `yield` is jobs finished per decision eaten. Above 1 the colony is making
 * fuel go further than the person could alone. At 1 it is break-even and not
 * worth running. Below 1 it is eating more than it makes, and the honest move
 * is to delete a gene.
 */
export function metabolism(record, col) {
  const cells = [...walk(record)];
  const finished = cells.filter((c) => c.fate === 'differentiated').length;
  const spent = col.atp;
  return {
    cells: cells.length,
    finished,
    quiescent: cells.filter((c) => c.fate === 'quiescent').length,
    dormant: cells.filter((c) => c.fate === 'dormant').length,
    broken: cells.filter((c) => BAD.includes(c.fate)),
    spent,
    pending: col.asked.length,
    yield: spent === 0 ? (finished > 0 ? Infinity : 0) : finished / spent,
  };
}
