/**
 * Writer A/B (spec #38, ticket #56): run one stored run's writer selection through the frozen old
 * writer prompt and the new one, with two writer models, proofread each digest and write a Markdown
 * report: attributions, sentence length, sentences with more than two numbers, spelling errors
 * before and after the proofreading pass, and the total cost.
 *
 * Makes live OpenRouter calls. The database is opened read-only: point --db at a COPY.
 * Usage: npx tsx scripts/writer-ab.ts --db <path> [--run <id>] [--models a,b] [--out <file>]
 */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { openReadOnlyDb } from '../src/server/sqlite.js';
import * as db from '../src/server/db.js';
import { proofreadDigest } from '../src/server/pipeline/proofread.js';
import { replayWriterInput } from '../src/server/pipeline/replay.js';
import { resolveLanguage, writeDigest } from '../src/server/pipeline/writer.js';
import { HELP, oldPromptInput, oldPromptLanguage, parseAbArgs, renderReport, runWriterAb } from './writerAb/ab.js';
import { oldWriterPrompts } from './writerAb/oldWriterPrompt.js';
import { loadSpellChecker } from './writerAb/spell.js';

const argv = process.argv.slice(2);
if (argv.includes('--help') || argv.includes('-h')) {
  console.log(HELP);
  process.exit(0);
}
const parsed = parseAbArgs(argv);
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
try {
  openReadOnlyDb(dbFile);
} catch (err) {
  db.exitOnRefusal(err);
}

const runId = args.run ?? db.listRuns().find((r) => db.listPosts(r.id, { stage: 'jev', limit: 1 }).length > 0)?.id;
if (!runId) {
  console.error('No run with surviving posts in this database; pass --run <id>.');
  process.exit(2);
}

const { input } = await replayWriterInput(runId);
const run = db.getRun(runId);
const project = run ? db.getProject(run.projectId) : null;
if (!project) throw new Error(`The project of run ${runId} no longer exists.`);

// The old prompt gets what the old writer got: the description, the legacy topic pair (a new-shape brief's filter rules as exclusions) and the config's section ids.
const old = oldWriterPrompts(
  oldPromptInput(project, {
    projectName: input.projectName,
    language: input.language,
    windowFrom: input.windowFrom,
    windowTo: input.windowTo,
    channels: input.channels,
    posts: input.posts,
  }),
);

const language = resolveLanguage(input);
console.error(`Run ${runId}: ${input.posts.length} posts in the writer selection, digest language ${language}, models ${args.models.join(', ')}.`);

const result = await runWriterAb({
  models: args.models,
  language,
  write: (prompt, model) => writeDigest(input, prompt === 'old' ? { model, prompts: old } : { model }),
  proofread: (doc) => proofreadDigest(doc, { language, reasoningEffort: input.reasoningEffort }),
  spellChecker: await loadSpellChecker(language),
});

const report = renderReport({ runId, models: args.models, language, oldLanguage: oldPromptLanguage(old.system), result });
if (args.out) fs.writeFileSync(args.out, report);
else process.stdout.write(report);
console.error(`Total cost: $${result.totalCostUsd.toFixed(4)}${args.out ? ` (report written to ${args.out})` : ''}`);
