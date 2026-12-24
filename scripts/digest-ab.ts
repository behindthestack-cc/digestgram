/**
 * Digest A/B (#105): the digest as release 0.5.0 wrote it and as it is written today, from the same
 * posts of one selection, several times each, side by side in a report.
 *
 * Makes live model calls, unless llm.baseUrl points elsewhere. --db is read and never written: the
 * script works on a copy beside it, which it brings up to this version and removes at the end.
 *
 *   CONFIG_PATH=<config.yaml> npx tsx scripts/digest-ab.ts --db <path> --list
 *   CONFIG_PATH=<config.yaml> npx tsx scripts/digest-ab.ts --db <path> --selection <id> --limit <USD> --out <file.md> [--times 3]
 */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import * as db from '../src/server/db.js';
import { listModels } from '../src/server/llm.js';
import { openUpToDate } from '../src/server/upgrade.js';
import { compareDigests, estimateUsd, renderDigestAb, selectionContext } from './writerAb/digestAb.js';

const USAGE = `Usage: npx tsx scripts/digest-ab.ts --db <path> --list
       npx tsx scripts/digest-ab.ts --db <path> --selection <id> --limit <USD> --out <file.md> [--times 3]`;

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
if (!values.list) {
  if (!values.selection) stop('--selection is missing.');
  if (!values.out) stop('--out is missing.');
  if (!(limitUsd > 0)) stop('--limit needs an amount in USD.');
  if (!Number.isInteger(times) || times < 1) stop('--times needs a whole number.');
}

// An older database is converted by opening it, so that is done to a copy.
const work = fs.mkdtempSync(path.join(path.dirname(given), '.digest-ab-'));
process.on('exit', () => fs.rmSync(work, { recursive: true, force: true }));
const copy = path.join(work, path.basename(given));
for (const suffix of ['', '-wal', '-shm']) {
  if (!fs.existsSync(given + suffix)) continue;
  fs.copyFileSync(given + suffix, copy + suffix);
  fs.chmodSync(copy + suffix, 0o600); // a copy kept read-only is still to be converted
}
openUpToDate(copy).close();
db.openReadOnlyDb(copy);

if (values.list) {
  console.log('selection                 posts kept   made');
  // Ids, counts and dates only: names and posts stay in the database.
  const all = db.getDb().prepare('SELECT id, created_at FROM selections ORDER BY created_at DESC').all() as { id: string; created_at: string }[];
  for (const s of all) {
    console.log(`${s.id.padEnd(25)} ${String(db.listPosts(s.id, { stage: 'jev' }).length).padStart(10)}   ${s.created_at}`);
  }
  process.exit(0);
}

const ctx = selectionContext(values.selection!);
const prices = new Map((await listModels().catch(() => ({ chat: [] }))).chat.map((m) => [m.id, m]));
const estimate = estimateUsd(ctx, (model) => prices.get(model) ?? null);
console.error(
  `Selection ${values.selection}: ${ctx.posts.length} posts. Estimated cost: ${((estimate.old + estimate.new) * times).toFixed(4)} USD ` +
    `for ${times} old and ${times} new digests (old ${estimate.old.toFixed(4)}, new ${estimate.new.toFixed(4)} each). Limit: ${limitUsd} USD.` +
    (estimate.unpriced.length ? ` No price is known for ${estimate.unpriced.join(', ')}, so they count nothing in the estimate.` : ''),
);

const result = await compareDigests(values.selection!, { times, limitUsd, estimate, progress: (text) => console.error(text) });
fs.writeFileSync(values.out!, renderDigestAb(result));
console.error(`${result.stopped ?? 'Done.'} Total cost: ${result.totalUsd.toFixed(4)} USD. Report written to ${values.out}.`);
