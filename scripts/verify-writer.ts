/**
 * Verify the writer on a stored run's replayed writer input: full writeDigest path (prompt, effort,
 * validation, id translation) with timing and cost. Optionally compare reasoning efforts.
 *
 * Usage: npx tsx scripts/verify-writer.ts <runId> [effort]
 */
import 'dotenv/config';
import { effectiveEffort } from '../src/server/appSettings.js';
import { getConfig } from '../src/server/config.js';
import { exitOnRefusal, getDb } from '../src/server/db.js';
import { replayWriterInput } from '../src/server/pipeline/replay.js';
import { writeDigest } from '../src/server/pipeline/writer.js';

const runId = process.argv[2];
const effort = process.argv[3] as 'minimal' | 'low' | 'medium' | 'high' | undefined;
if (!runId) throw new Error('usage: verify-writer.ts <runId> [effort]');

try {
  getDb();
} catch (err) {
  exitOnRefusal(err);
}
const cfg = getConfig();

const { input, provenance } = await replayWriterInput(runId, { effort });
const writerPosts = input.posts;
for (const p of provenance) console.log(`  ${p.field} = ${JSON.stringify(p.value)}  <- ${p.source}`);

console.log(
  `run ${runId}: ${writerPosts.length} posts, ${cfg.digest.writerPostChars} chars each, ` +
    `effort=${effectiveEffort(input.reasoningEffort) ?? 'none'}, maxTokens=${cfg.llm.writerMaxTokens}, timeout=${cfg.llm.writerTimeoutMs} ms`,
);

const started = Date.now();
const outcome = await writeDigest(input);
const seconds = (Date.now() - started) / 1000;
const doc = outcome.doc;
console.log(`\nwritten in ${seconds.toFixed(1)}s by ${outcome.model}${outcome.repaired ? ' (after a repair round)' : ''}`);
console.log(`usage: ${outcome.usage.inputTokens} in / ${outcome.usage.outputTokens} out, $${outcome.usage.costUsd.toFixed(5)}`);
console.log(`title: ${doc.title}`);
console.log(`subtitle: ${doc.subtitle}`);
console.log(`summary: ${doc.summary.replace(/\s+/g, ' ').slice(0, 300)}`);
console.log(`themes: ${doc.themes.join(' · ')}`);
for (const section of doc.sections) {
  const kinds = section.blocks.map((b) => b.type).join(', ');
  console.log(`  § ${section.heading} [${section.id}] — ${section.blocks.length} blocks (${kinds})`);
}
console.log(`notable: ${doc.notable.length} entries, first=${JSON.stringify(doc.notable[0] ?? null)}`);
const quoted = doc.sections.flatMap((s) => s.blocks).filter((b) => b.type === 'quote');
console.log(`quotes with a resolved postId: ${quoted.filter((b) => b.postId && b.postId.includes(':')).length}/${quoted.length}`);
