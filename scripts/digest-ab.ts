/**
 * Digest A/B (#105): the digest as release 0.5.0 wrote it and as it is written today, from the same
 * posts of one selection, several times each, side by side in a report.
 *
 * Makes live model calls, unless llm.baseUrl points elsewhere. --db is read and never written: the
 * script works on a copy beside it, which it brings up to this version and removes at the end.
 *
 *   CONFIG_PATH=<config.yaml> npx tsx scripts/digest-ab.ts --db <path> --list
 *   CONFIG_PATH=<config.yaml> npx tsx scripts/digest-ab.ts --db <path> --selection <id> --limit <USD> --out <file.md> [--times 3]
 *
 * --new-only writes no old digest: the new ones stand beside the newest stored digest of the selection.
 * --relevance and --signal compare a stricter selection, as the app would make it from this one's
 * stored answers. Nothing is asked for it.
 */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import * as db from '../src/server/db.js';
import { listModels } from '../src/server/llm.js';
import { openUpToDate } from '../src/server/db/open.js';
import { DatabaseRefusal } from '../src/server/db/refusal.js';
import { amount, compareDigests, estimateUsd, renderDigestAb, selectionContext, storedDigest, type SelectionContext, type Thresholds } from './writerAb/digestAb.js';

const USAGE = `Usage: npx tsx scripts/digest-ab.ts --db <path> --list
       npx tsx scripts/digest-ab.ts --db <path> --selection <id> --limit <USD> --out <file.md> [--times 3]
           [--new-only | --relevance <0 to 1> --signal <0 to 1>]`;

const stop = (text: string): never => {
  console.error(`${text}\n\n${USAGE}`);
  process.exit(2);
};

const { values } = parseArgs({
  options: {
    db: { type: 'string' },
    list: { type: 'boolean' },
    selection: { type: 'string' },
    times: { type: 'string', default: '3' },
    'new-only': { type: 'boolean', default: false },
    relevance: { type: 'string' },
    signal: { type: 'string' },
    limit: { type: 'string' },
    out: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  },
});
if (values.help) {
  console.log(USAGE);
  process.exit(0);
}
const given = path.resolve(values.db ?? stop('--db is missing.'));
if (!fs.existsSync(given)) stop(`No database at ${given}.`);
const times = Number(values.times);
const limitUsd = Number(values.limit);
const newOnly = values['new-only'];
const thresholds: Thresholds | undefined =
  values.relevance === undefined && values.signal === undefined
    ? undefined
    : { relevanceThreshold: Number(values.relevance), minSignal: Number(values.signal) };
if (!values.list) {
  if (!values.selection) stop('--selection is missing.');
  if (!values.out) stop('--out is missing.');
  if (!(limitUsd > 0)) stop('--limit needs an amount in USD.');
  if (!Number.isInteger(times) || times < 1) stop('--times needs a whole number.');
  if (thresholds && !Object.values(thresholds).every((t) => t >= 0 && t <= 1)) stop('--relevance and --signal need a number from 0 to 1, both of them.');
  if (thresholds && newOnly) stop('A stricter selection has no stored digest, so --new-only can’t be used with --relevance and --signal.');
}

// Opening a database can write to it, and converts one that is older than this code, so that is done to a copy.
const work = fs.mkdtempSync(path.join(path.dirname(given), '.digest-ab-'));
process.on('exit', () => fs.rmSync(work, { recursive: true, force: true }));
const copy = path.join(work, path.basename(given));
for (const suffix of ['', '-wal', '-shm']) {
  if (!fs.existsSync(given + suffix)) continue;
  fs.copyFileSync(given + suffix, copy + suffix);
  fs.chmodSync(copy + suffix, 0o600); // a copy kept read-only is still to be converted
}
try {
  openUpToDate(copy).close();
  db.openReadOnlyDb(copy);
} catch (err) {
  if (!(err instanceof DatabaseRefusal)) throw err;
  // The user knows their own file, not the copy. The copy goes when the process exits.
  console.error(err.message.split(copy).join(given));
  process.exit(1);
}

if (values.list) {
  console.log('selection                 posts kept   made');
  // Ids, counts and dates only: names and posts stay in the database.
  const all = db.getDb().prepare('SELECT id, created_at FROM selections ORDER BY created_at DESC').all() as { id: string; created_at: string }[];
  for (const s of all) {
    console.log(`${s.id.padEnd(25)} ${String(db.listPosts(s.id, { stage: 'jev' }).length).padStart(10)}   ${s.created_at}`);
  }
  process.exit(0);
}

/** What can't be compared is said before anything is paid. */
function chosen(): SelectionContext {
  try {
    const ctx = selectionContext(values.selection!, thresholds);
    if (newOnly) storedDigest(ctx);
    return ctx;
  } catch (err) {
    return stop((err as Error).message);
  }
}
const ctx = chosen();
const prices = new Map((await listModels().catch(() => ({ chat: [] }))).chat.map((m) => [m.id, m]));
const estimate = estimateUsd(ctx, (model) => prices.get(model) ?? null);
const ways = newOnly ? (['new'] as const) : (['old', 'new'] as const);
const usd = (n: number) => n.toFixed(4);
console.error(
  `Selection ${ctx.selectionId}: ${ctx.posts.length} posts. Estimated cost: ${usd(ways.reduce((sum, way) => sum + estimate[way], 0) * times)} USD ` +
    `for ${ways.map((way) => `${times} ${way}`).join(' and ')} ${ways.length * times === 1 ? 'digest' : 'digests'}. Limit: ${limitUsd} USD.\n` +
    ways
      .map((way) => {
        const { readers, writer, proofreader } = estimate.byStage[way];
        return `One ${way} digest: ${usd(estimate[way])} USD (${way === 'old' ? 'filter model' : 'readers'} ${usd(readers)}, writer ${usd(writer)}, proofreader ${usd(proofreader)}).`;
      })
      .join('\n') +
    (estimate.unpriced.length ? `\nNo price is known for ${estimate.unpriced.join(', ')}, so they count nothing in the estimate.` : ''),
);

const result = await compareDigests(ctx, { times, limitUsd, newOnly, estimate, progress: (text) => console.error(text) });
fs.writeFileSync(values.out!, renderDigestAb(result));
console.error(`${result.stopped ?? 'Done.'} Total cost: ${amount(result.total)}. Report written to ${values.out}.`);
