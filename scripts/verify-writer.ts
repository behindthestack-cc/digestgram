/**
 * Verify the writer on a stored run's real corpus: full writeDigest path (prompt, effort,
 * validation, id translation) with timing and cost. Optionally compare reasoning efforts.
 *
 * Usage: npx tsx scripts/verify-writer.ts <runId> [effort]
 */
import 'dotenv/config';
import { getConfig } from '../src/server/config.js';
import { getDb, listChannels, listPosts } from '../src/server/db.js';
import { truncate } from '../src/server/util.js';
import { writeDigest, type WriterInput, type WriterPost } from '../src/server/pipeline/writer.js';

const runId = process.argv[2];
const effort = process.argv[3] as 'minimal' | 'low' | 'medium' | 'high' | undefined;
if (!runId) throw new Error('usage: verify-writer.ts <runId> [effort]');

getDb();
const cfg = getConfig();
if (effort) cfg.llm.reasoningEffort = effort;

const all = listPosts(runId, { stage: 'llm', limit: 500 });
const channels = listChannels(runId);
const writerPosts: WriterPost[] = all.slice(0, cfg.digest.maxItemsForWriter).map((p) => ({
  key: `${p.channelTgId}:${p.msgId}`,
  channel: p.channelTitle ?? p.channelTgId,
  username: p.channelUsername ?? null,
  date: p.date,
  views: p.views,
  importance: 5,
  gist: truncate(p.text.replace(/\s+/g, ' '), 160),
  text: truncate(p.text, cfg.digest.writerPostChars),
}));

const input: WriterInput = {
  projectName: 'AI и технологии (live check)',
  description: '',
  topic: 'Дайджест русскоязычных Telegram-каналов: новости и аналитика об ИИ, нейросетях и технологиях',
  exclusions: 'Реклама курсов, розыгрыши, крипто-сигналы, вакансии',
  language: 'ru',
  windowFrom: '2026-12-01 23:00 UTC',
  windowTo: '2026-12-04 23:00 UTC',
  channels: channels.map((c) => ({ title: c.title, username: c.username, participants: c.participants })),
  posts: writerPosts,
};

console.log(
  `run ${runId}: ${writerPosts.length} posts, ${cfg.digest.writerPostChars} chars each, ` +
    `effort=${cfg.llm.reasoningEffort}, maxTokens=${cfg.llm.writerMaxTokens}, timeout=${cfg.llm.writerTimeoutMs} ms`,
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
