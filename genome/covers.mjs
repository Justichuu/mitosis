/**
 * One genome: cover images for the ChuuMind shelves.
 *
 * Chosen because it is real blocking work rather than a demonstration. Nothing
 * gets listed on Gumroad or Etsy without cover images, and none exist. Twelve
 * tiny jobs, each one verifiable by looking at a file, each one worthless on
 * its own and unblocking money together. That is the exact shape a colony is
 * for -- and the exact shape a person is worst at, because twelve boring jobs
 * cost twelve separate acts of starting.
 *
 * Three tiers, which is where the division happens:
 *
 *   covers          root. Divides once per product.
 *   product-covers  divides once per card, per size.
 *   card            a worker. Draws one PNG, then checks the PNG is really there.
 *
 * The fuel: exactly ONE human decision in the whole colony -- what size, which
 * depends on which shelf, which is a business call and not a fact on disk. It
 * is asked once, stored, inherited by all twelve workers, and never asked
 * again on any future run. One decision in, twelve jobs out.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const RENDER = resolve(here, '..', 'render_card.py');
export const OUT = resolve(here, '..', 'out');

/**
 * Every question this genome is permitted to ask, declared before it runs.
 *
 * This list is the entire lifetime cost of the colony in human attention. Not
 * per run -- ever. Adding a line here is the only way to make it cost more, and
 * that edit is visible in a diff, which is the point.
 */
export const QUESTIONS = ['covers.size'];

// The shelves want different shapes. This is the only thing here a human has to
// settle, because it is a decision about where to sell rather than a fact.
export const SIZES = {
  gumroad: { w: 1280, h: 720 },
  etsy: { w: 2000, h: 2000 },
};

const PRODUCTS = {
  write: {
    name: 'ChuuWrite',
    price: '$14, once',
    what: 'A writing desk that reads what you wrote, back to you.',
  },
  instruct: {
    name: 'ChuuInstruct',
    price: '$12, once',
    what: 'Writes the rules file your coding agent actually follows.',
  },
  tools4chuu: {
    name: 'tools4chuu',
    price: '$19, once',
    what: 'Both tools, one price, no account between you and either.',
  },
  pro: {
    name: 'ChuuInstruct Pro',
    price: '$39, once',
    what: 'Twenty-two rules that survived contact with working repos.',
  },
};

const SLOTS = {
  hero: (p) => ({ kind: 'hero', title: p.name, sub: p.price, note: 'chuumind.com' }),
  promise: () => ({
    kind: 'promise',
    title: 'No account.\nNo cloud.\nNo subscription.',
    sub: 'It runs on your machine and stays there.',
    note: '',
  }),
  what: (p) => ({ kind: 'what', title: p.what, sub: '', note: 'chuumind.com' }),
};

const cardPath = (product, slot, size) => resolve(OUT, `${product}-${slot}-${size}.png`);

/** Read a PNG's real dimensions from its header. Trusting the filename is not checking. */
function pngSize(path) {
  const head = readFileSync(path).subarray(0, 24);
  if (head.length < 24 || head.readUInt32BE(0) !== 0x89504e47) return null;
  return { w: head.readUInt32BE(16), h: head.readUInt32BE(20) };
}

/** Which sizes this run is producing, from the one decision that was made. */
const chosen = (dna) => {
  const pick = dna.strain?.['covers.size'] ?? 'gumroad';
  return pick === 'both' ? ['gumroad', 'etsy'] : [pick];
};

const allCards = (dna) => {
  const out = [];
  for (const product of Object.keys(PRODUCTS)) {
    for (const slot of Object.keys(SLOTS)) {
      for (const size of chosen(dna)) out.push({ product, slot, size });
    }
  }
  return out;
};

/** Does one card exist, non-empty, at the size it claims? */
function cardOk(product, slot, size) {
  const path = cardPath(product, slot, size);
  if (!existsSync(path)) return { ok: false, detail: 'missing' };
  if (statSync(path).size < 512) return { ok: false, detail: 'file is a stub' };
  const got = pngSize(path);
  const want = SIZES[size];
  if (!got) return { ok: false, detail: 'not a readable PNG' };
  if (got.w !== want.w || got.h !== want.h) {
    return { ok: false, detail: `is ${got.w}x${got.h}, wanted ${want.w}x${want.h}` };
  }
  return { ok: true, detail: `${got.w}x${got.h}` };
}

export const genome = {
  covers: {
    describe: 'every product has a full set of cover images',

    check(dna) {
      if (!dna.strain?.['covers.size']) return { ok: false, detail: 'size not decided yet' };
      const want = allCards(dna);
      const bad = want.filter((c) => !cardOk(c.product, c.slot, c.size).ok);
      return { ok: bad.length === 0, detail: bad.length ? `${bad.length} of ${want.length} missing` : `${want.length} present` };
    },

    // The only question in the entire colony. Everything else is a fact on disk.
    needs() {
      return {
        id: 'covers.size',
        ask: 'What size should the cover images be?',
        why: 'Gumroad wants 1280x720. Etsy wants 2000x2000 square. Which shelf goes first?',
        options: ['gumroad', 'etsy', 'both'],
        fallback: 'gumroad',
      };
    },

    split(dna) {
      return Object.keys(PRODUCTS).map((product) => ({ gene: 'product-covers', arg: { product } }));
    },
  },

  'product-covers': {
    describe: 'one product has all of its cards',

    check(dna) {
      const { product } = dna.arg;
      const want = allCards(dna).filter((c) => c.product === product);
      const bad = want.filter((c) => !cardOk(c.product, c.slot, c.size).ok);
      return { ok: bad.length === 0, detail: bad.length ? `${bad.length} of ${want.length} missing` : `${want.length} present` };
    },

    split(dna) {
      const { product } = dna.arg;
      return allCards(dna)
        .filter((c) => c.product === product)
        .map((c) => ({ gene: 'card', arg: c }));
    },
  },

  card: {
    describe: 'one cover image exists at the right size',

    check(dna) {
      const { product, slot, size } = dna.arg;
      return cardOk(product, slot, size);
    },

    work(dna) {
      const { product, slot, size } = dna.arg;
      const p = PRODUCTS[product];
      const spec = SLOTS[slot](p);
      const dim = SIZES[size];
      const out = cardPath(product, slot, size);
      mkdirSync(dirname(out), { recursive: true });

      execFileSync(
        process.env.PYTHON || 'python',
        [
          RENDER,
          '--out', out,
          '--w', String(dim.w),
          '--h', String(dim.h),
          '--kind', spec.kind,
          '--title', spec.title,
          '--sub', spec.sub,
          '--note', spec.note,
        ],
        { stdio: 'pipe', timeout: 60000 },
      );
      return `drew ${product}-${slot}-${size}.png`;
    },
  },
};

export default genome;
