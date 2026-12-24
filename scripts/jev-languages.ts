/**
 * How well does Jev judge posts in one language? (spec #66) A strong model judges a random sample of
 * stored posts, each alone and against Jev's own criteria; the report says how many relevant posts
 * Jev misses at each threshold and how many irrelevant ones it keeps.
 *
 * Makes live OpenRouter calls. The database is opened read-only: point --db at a COPY. Everything it
 * writes goes to --out and holds post text, so keep that folder out of the repository.
 * Usage: npx tsx scripts/jev-languages.ts --db <path> --language fa --out <folder> [--posts 300]
 */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { getConfig } from '../src/server/config.js';
import * as db from '../src/server/db.js';
import { listModels } from '../src/server/llm.js';
import { topicForProject, type FilterBrief } from '../src/server/pipeline/brief.js';
import { classifyWithJev } from '../src/server/pipeline/jev.js';
import { judgePost, translateBrief, translatePost } from './jevLanguages/judge.js';
import { emptyAnswers, estimateCost, HELP, LEDGER_HEAD, ledgerRow, ledgerTotal, measure, measuredArm, parseMeasureArgs, type Answers } from './jevLanguages/measure.js';
import { pickDisagreements, renderReport } from './jevLanguages/report.js';
import { drawSample, usablePosts } from './jevLanguages/sample.js';

const argv = process.argv.slice(2);
if (argv.includes('--help') || argv.includes('-h')) {
  console.log(HELP);
  process.exit(0);
}
const parsed = parseMeasureArgs(argv);
if (!parsed.ok) {
  console.error(`${parsed.error}\n\n${HELP}`);
  process.exit(2);
}
const { args } = parsed;
const dbFile = path.resolve(args.db);
if (!fs.existsSync(dbFile)) {
  console.error(`No database at ${dbFile}.`);
  process.exit(2);
}
db.openDbForScript(dbFile);
const cfg = getConfig();
if (args.jev) cfg.jev.model = args.jev;

const runs = db.listRuns().filter((r) => r.kind === 'walk' && (!args.runs || args.runs.includes(r.id)));
const population = usablePosts(runs, (id) => db.listPosts(db.selectionOfRun(id)), args.language);
if (population.length === 0) {
  console.error(`No posts in "${args.language}" with an answer from Jev in ${runs.length} runs.`);
  process.exit(2);
}
const briefs = new Map<string, FilterBrief>();
for (const id of new Set(population.map((p) => p.projectId))) {
  const project = db.getProject(id);
  if (!project) throw new Error(`Project ${id} no longer exists.`);
  const { topicStatement, coverage, filterRules } = topicForProject(project);
  briefs.set(id, { topicStatement, coverage, filterRules });
}

fs.mkdirSync(args.out, { recursive: true });
const file = (name: string) => path.join(args.out, name);
const read = (name: string): string | null => (fs.existsSync(file(name)) ? fs.readFileSync(file(name), 'utf8') : null);
const answersFile = `${args.language}-answers.json`;
const answers = { ...emptyAnswers(), ...(JSON.parse(read(answersFile) ?? '{}') as Partial<Answers>) };
const judgeId = `${args.judge} (effort ${args.effort ?? 'none'})`;

const spent = ledgerTotal(read('costs.md') ?? '');
const { chat } = await listModels();
const price = chat.find((m) => m.id === args.judge);
if (!price) throw new Error(`OpenRouter doesn't list ${args.judge}.`);
const open = drawSample(population, args.posts, args.seed).filter((p) => !answers.judge[judgeId]?.[p.key]);
const expected = estimateCost(open, briefs, { prompt: price.promptPrice ?? 0, completion: price.completionPrice ?? 0 });
console.error(
  `${population.length} usable posts, ${open.length} of ${Math.min(args.posts, population.length)} still to judge with ${judgeId}: about $${expected.toFixed(3)}, plus a few cents for Jev. Spent so far: $${spent.toFixed(4)} of $${args.maxUsd}.`,
);
if (args.estimate) process.exit(0);

const result = await measure(
  population,
  briefs,
  { language: args.language, posts: args.posts, seed: args.seed, judgeId, jevModel: cfg.jev.model, translator: args.translator, budgetUsd: args.maxUsd - spent, concurrency: cfg.llm.maxConcurrency },
  answers,
  {
    judge: (post, brief) => judgePost(post, brief, { model: args.judge, effort: args.effort }),
    askJev: async (posts, brief) => {
      const { verdicts, calls, usage } = await classifyWithJev(posts, brief, { onBatchError: ({ error }) => console.error(`Jev: a batch failed: ${error}`) });
      return { verdicts, calls, costUsd: usage.costUsd };
    },
    translate: (brief, language) => translateBrief(brief, language, args.judge),
    translatePost: (text) => translatePost(text, args.translator!),
    save: (a) => fs.writeFileSync(file(answersFile), JSON.stringify(a, null, 1)),
    charge: (row) => {
      if (!fs.existsSync(file('costs.md'))) fs.writeFileSync(file('costs.md'), LEDGER_HEAD);
      fs.appendFileSync(file('costs.md'), `${ledgerRow({ ...row, at: new Date().toISOString().slice(0, 16), language: args.language })}\n`);
    },
  },
);

// What a selection keeps is what reaches a digest, so its thresholds are the ones measured.
const limits = { ...cfg.selection };
// Another model than the stored runs' gets its own report, on its own answers.
const main = measuredArm(cfg.jev.model, runs.map((r) => r.stats.models.jev));
const other = main !== 'stored';
if (!other) {
  const picked = pickDisagreements(result.judged, limits, 40, args.seed);
  fs.writeFileSync(
    file(`${args.language}-disagreements.md`),
    [
      `Is each post relevant under its criteria? Answer in ${args.language}-third-opinion.json: {"<id>": true, ...}. Jev and the strong model disagree on every one; which of them said what is not shown.`,
      ...[...briefs].map(([id, brief], i) => `## Criteria ${i + 1}\n\n${JSON.stringify(brief, null, 1)}\n\n(posts: ${picked.filter((d) => d.item.post.projectId === id).map((d) => d.id).join(', ')})`),
      ...picked.map((d) => `## ${d.id}: ${d.item.post.channel}\n\n${d.item.post.text}`),
    ].join('\n\n'),
  );
}
const opinion = read(`${args.language}-third-opinion.json`);
const report = renderReport({
  language: args.language,
  population,
  result,
  limits,
  judgeId,
  jevModel: cfg.jev.model,
  cutAt: cfg.jev.maxCharsPerPost,
  main,
  // The reader's posts were picked from the stored run's disagreements, so they say nothing about another model.
  third: opinion && !other ? (JSON.parse(opinion) as Record<string, boolean>) : null,
});
const reportFile = file(`${args.language}-report${other ? `-${cfg.jev.model.replace(/\W+/g, '-')}` : ''}.md`);
fs.writeFileSync(reportFile, report);
console.error(`Report: ${reportFile}. Spent in this folder: $${ledgerTotal(read('costs.md') ?? '').toFixed(4)}.`);
