/**
 * A small real try of the stronger model of a scope check (#147): it takes the stored answers of a
 * real check, lets the model read what the app would let it read, and prints numbers only.
 *
 * Makes live OpenRouter calls unless the config names a fake gateway (llm.baseUrl). The database is
 * opened read-only: point --db at a COPY. --out holds post ids and answers: keep it out of the repository.
 * Usage: npx tsx scripts/try-reader.ts --db <copy.sqlite> --answers <answers.json> --out <folder>
 */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseArgs } from 'node:util';
import { getConfig } from '../src/server/config.js';
import type { PostRow } from '../src/server/db/scopeChecks.js';
import { listModels } from '../src/server/llm.js';
import type { ReaderSettings } from '../src/server/pipeline/secondReader.js';
import { drawKey, type SampledGroup } from '../src/server/scopeCheck/draw.js';
import { readerQuestion } from '../src/server/scopeCheck/question.js';
import { askReader, choosePosts, readingUsd, stageGroup, type Readable } from '../src/server/scopeCheck/reading.js';
import { BANDS, estimateStages, type StageEstimate } from '../src/server/scopeCheck/secondStage.js';
import { DEFAULT_LIMITS } from '../src/shared/scopeCheck.js';

const HELP = `Usage: npx tsx scripts/try-reader.ts --db <copy.sqlite> --answers <answers.json> --out <folder> [options]

  --db <path>       a copy of the database the check ran on (opened read-only)
  --answers <path>  the answers of the check: {selection, seed, posts: [{postId, group, probability}]}
  --out <path>      where reads.json and report.md go. Keep it out of the repository.
  --model <id>      the model that reads (default: the config's)
  --max-usd <n>     no request starts that could take the cost over this (default 0.01)
  --estimate        print what the run would read and cost, and stop
`;

const text = { type: 'string' } as const;
const { values } = parseArgs({ options: { db: text, answers: text, out: text, model: text, 'max-usd': text, estimate: { type: 'boolean' }, help: { type: 'boolean' } } });
const maxUsd = Number(values['max-usd'] ?? 0.01);
if (values.help || !values.db || !values.answers || !values.out || !(maxUsd > 0)) {
  console.log(HELP);
  process.exit(values.help ? 0 : 2);
}

interface Answers {
  selection: string;
  seed: number;
  posts: { postId: number; group: SampledGroup; probability: number | null }[];
}
const answers = JSON.parse(fs.readFileSync(values.answers, 'utf8')) as Answers;
const db = new DatabaseSync(path.resolve(values.db), { readOnly: true });
const check = db
  .prepare('SELECT post_question, groups_json, selected_size, left_out_size FROM scope_checks WHERE selection_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1')
  .get(answers.selection) as { post_question: string; groups_json: string; selected_size: number; left_out_size: number } | undefined;
if (!check) throw new Error('The database holds no check of that selection.');
const of = db.prepare(
  `SELECT p.channel_tg_id, p.msg_id, p.text, COALESCE(c.title, p.channel_tg_id) AS title FROM collection_posts p
   LEFT JOIN collection_channels c ON c.collection_id = p.collection_id AND c.tg_id = p.channel_tg_id WHERE p.id = ?`,
);
const byId = new Map<number, { channel: string; text: string }>();
const keys = new Map<number, string>();
for (const a of answers.posts) {
  const row = of.get(a.postId) as { channel_tg_id: string; msg_id: number; text: string; title: string } | undefined;
  if (!row) throw new Error('The answers name a post that the database doesn’t hold.');
  byId.set(a.postId, { channel: row.title, text: row.text });
  keys.set(a.postId, drawKey(answers.seed, a.group, { channelTgId: row.channel_tg_id, msgId: Number(row.msg_id) }));
}
/** The rows as the app holds them: each group in the order of its draw. */
const rows: PostRow[] = [...answers.posts]
  .sort((a, b) => (keys.get(a.postId)! < keys.get(b.postId)! ? -1 : 1))
  .map((a, place) => ({ postId: a.postId, stratum: a.group, place, probability: a.probability, failure: null, reader: null }));
const groups = JSON.parse(check.groups_json) as { selected: number; leftOut: number };
const readable: Readable = { seed: answers.seed, postQuestion: check.post_question, groups, selectedSize: check.selected_size, leftOutSize: check.left_out_size };

const cfg = getConfig().scopeCheck;
const settings: ReaderSettings = { model: values.model ?? cfg.readerModel, effort: cfg.readerEffort, postsPerRequest: cfg.postsPerRequest, concurrency: 4 };
const listed = (await listModels()).chat.find((m) => m.id === settings.model);
if (!listed?.promptPrice || !listed.completionPrice) {
  console.error(`The price of ${settings.model} isn't listed, so no limit could be promised.`);
  process.exit(1);
}
const price = { prompt: listed.promptPrice, completion: listed.completionPrice };
const choice = choosePosts(readable, rows, byId, { budgetUsd: maxUsd, price, perRequest: settings.postsPerRequest, effort: settings.effort });
const expected = readingUsd(choice.rows.map((r) => byId.get(r.postId)!), readable.postQuestion, price, settings.postsPerRequest, settings.effort);
console.log(`${choice.rows.length} posts to read with ${settings.model}: about $${expected.toFixed(4)}, limit $${maxUsd}.${choice.limited ? ' Fewer than wanted, because of the limit.' : ''}`);
if (values.estimate) process.exit(0);

fs.mkdirSync(values.out, { recursive: true });
const verdicts = new Map<number, boolean>();
const usage = { requests: 0, failed: 0, inputTokens: 0, outputTokens: 0, costUsd: 0 };
const { stopped } = await askReader(
  choice.rows.map((r) => ({ key: String(r.postId), ...byId.get(r.postId)! })),
  {
    question: readerQuestion(readable.postQuestion),
    settings,
    budgetUsd: maxUsd,
    cancelled: () => false,
    onRequest: (outcome) => {
      usage.requests++;
      usage.failed += outcome.requests[0]?.error ? 1 : 0;
      usage.inputTokens += outcome.usage.inputTokens;
      usage.outputTokens += outcome.usage.outputTokens;
      usage.costUsd += outcome.usage.costUsd;
      for (const [key, verdict] of outcome.verdicts) verdicts.set(Number(key), verdict);
      fs.writeFileSync(path.join(values.out!, 'reads.json'), JSON.stringify({ model: settings.model, usage, verdicts: [...verdicts] }, null, 1));
    },
  },
);

const group = (of: SampledGroup, verdictsToo: boolean) =>
  stageGroup(
    rows.map((r) => ({ ...r, reader: verdictsToo ? (verdicts.get(r.postId) ?? null) : null })),
    of,
    of === 'selected' ? groups.selected : groups.leftOut,
    of === 'selected' ? readable.selectedSize : readable.leftOutSize,
  );
const estimate = (read: boolean) => estimateStages(group('selected', read), group('left_out', read), DEFAULT_LIMITS);
const percent = (v: number) => `${Math.round(v * 100)}%`;
const said = (e: StageEstimate) => {
  const g = (x: StageEstimate['selected']) => `${x.point === null ? '—' : Math.round(x.point)} (${x.low}–${x.high})`;
  return `selected ${g(e.selected)}, left out ${g(e.leftOut)}, share ${e.share ? `${percent(e.share.low)}–${percent(e.share.high)}` : '—'}, ${e.results.join(' or ') || e.state}`;
};

const lines = [
  `# A try of ${settings.model}, effort ${settings.effort}, ${settings.postsPerRequest} posts per request`,
  '',
  '| Jev from | selected: in sample | read | confirmed | left out: in sample | read | confirmed |',
  '|---|---|---|---|---|---|---|',
  ...BANDS.map((from, h) => {
    const cells = (['selected', 'left_out'] as const).flatMap((of) => {
      const band = group(of, true).bands[h]!;
      return [band.answered, band.read, band.confirmed];
    });
    return `| ${from} | ${cells.join(' | ')} |`;
  }),
  '',
  `Requests: ${usage.requests}, failed: ${usage.failed}${stopped ? ', stopped at the limit' : ''}. Posts answered: ${verdicts.size} of ${choice.rows.length}.`,
  `Tokens: ${usage.inputTokens} in, ${usage.outputTokens} out. Cost: $${usage.costUsd.toFixed(5)}${verdicts.size ? ` ($${(usage.costUsd / verdicts.size).toFixed(6)} per post)` : ''}.`,
  `Without the reader: ${said(estimate(false))}.`,
  `With the reader: ${said(estimate(true))}.`,
];
fs.writeFileSync(path.join(values.out, 'report.md'), `${lines.join('\n')}\n`);
console.log(lines.join('\n'));
