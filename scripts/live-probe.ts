/**
 * Live smoke probe against the real Telegram account and OpenRouter.
 * Usage: npx tsx scripts/live-probe.ts [seedUsername]
 *
 * Checks, in order: resolve → describe → read posts → prefilter → similar channels →
 * one Jev batch. Prints real numbers so a broken integration is obvious.
 */
import 'dotenv/config';
import fs from 'node:fs';
import { absolutePath, getConfig } from '../src/server/config.js';
import { openDbForScript } from '../src/server/db.js';
import { describeChannel, disconnect, fetchPosts, resolveChannel, similarChannels } from '../src/server/telegram.js';
import { Prefilter } from '../src/server/filter/prefilter.js';
import { classifyWithJev } from '../src/server/filter/jev.js';

const seed = process.argv[2] ?? 'DeepTechNET';
const cfg = getConfig();
// The keys may be stored there. Without a database they come from the environment.
if (fs.existsSync(absolutePath(cfg.storage.dbPath))) openDbForScript();
const ms = (t: number) => `${(performance.now() - t).toFixed(0)} ms`;

const line = (s = '') => console.log(s);
const head = (s: string) => line(`\n=== ${s} ===`);

async function main() {
  head(`resolve @${seed}`);
  let t = performance.now();
  const ch = await resolveChannel(seed);
  line(`ok in ${ms(t)}: "${ch.title}" tgId=${ch.tgId} username=${ch.username ?? '-'}`);

  head('describe');
  t = performance.now();
  const described = await describeChannel(ch);
  line(
    `ok in ${ms(t)}: participants=${described.participants ?? '?'} verified=${described.verified} ` +
      `about=${(described.about ?? '').replace(/\s+/g, ' ').slice(0, 90)}`,
  );

  head(`fetchPosts (limit ${cfg.crawl.postsPerChannel}, lookback ${cfg.crawl.lookbackHours}h)`);
  const sinceUnix = Math.floor(Date.now() / 1000) - cfg.crawl.lookbackHours * 3600;
  t = performance.now();
  const posts = await fetchPosts(described, { limit: cfg.crawl.postsPerChannel, sinceUnix });
  line(`ok in ${ms(t)}: ${posts.length} posts`);
  const newestPost = posts[0];
  const oldestPost = posts.at(-1);
  if (newestPost && oldestPost) {
    const newest = new Date(newestPost.date * 1000).toISOString().slice(0, 16);
    const oldest = new Date(oldestPost.date * 1000).toISOString().slice(0, 16);
    const withLinks = posts.filter((p) => p.links.length > 0).length;
    const fwd = posts.filter((p) => p.isForward).length;
    const media = posts.filter((p) => p.hasMedia).length;
    const views = posts.map((p) => p.views).sort((a, b) => a - b);
    line(`  window ${oldest} … ${newest} (UTC)`);
    line(`  links=${withLinks} forwards=${fwd} media=${media} medianViews=${views[Math.floor(views.length / 2)] ?? 0}`);
    line(`  sample: ${newestPost.text.replace(/\s+/g, ' ').slice(0, 110)}…`);
  }

  head('prefilter (deterministic, stage 1)');
  const pre = new Prefilter();
  const verdicts = pre.apply(posts);
  const reasons = new Map<string, number>();
  for (const v of verdicts) if (!v.verdict.keep) reasons.set(v.verdict.reason!, (reasons.get(v.verdict.reason!) ?? 0) + 1);
  const kept = verdicts.filter((v) => v.verdict.keep).map((v) => v.post);
  line(`${posts.length} → ${kept.length} kept`);
  for (const [reason, n] of [...reasons].sort((a, b) => b[1] - a[1])) line(`  dropped ${String(n).padStart(3)} × ${reason}`);

  head(`similarChannels (limit ${cfg.crawl.maxSimilarPerChannel})`);
  t = performance.now();
  try {
    const similar = await similarChannels(described, cfg.crawl.maxSimilarPerChannel);
    line(`ok in ${ms(t)}: ${similar.length} channels`);
    for (const s of similar.slice(0, 12)) {
      line(`  - ${(s.username ?? '(private)').padEnd(30)} ${String(s.participants ?? '?').padStart(8)}  ${(s.title ?? '').slice(0, 38)}`);
    }
  } catch (err) {
    line(`FAILED in ${ms(t)}: ${(err as Error).message}`);
  }

  head('Jev batch (stage 2, real OpenRouter decisions call)');
  const inputs = kept.slice(0, 30).map((p, i) => ({
    key: `p${i}`,
    channel: described.username ?? described.title,
    text: p.text,
  }));
  line(`sending ${inputs.length} posts in one request…`);
  t = performance.now();
  const outcome = await classifyWithJev(inputs, {
    topicStatement: 'AI, machine learning and technology news and analysis',
    coverage: [],
    filterRules: ['advertising, giveaways, course sales, recruitment, crypto trading signals'],
  });
  const all = [...outcome.verdicts.values()];
  const keep = all.filter((v) => v.keep);
  line(`ok in ${ms(t)}: calls=${outcome.calls} failures=${outcome.failures} verdicts=${all.length} keep=${keep.length}`);
  const kinds = new Map<string, number>();
  for (const v of all) kinds.set(v.kind ?? 'null', (kinds.get(v.kind ?? 'null') ?? 0) + 1);
  line(`  kinds: ${[...kinds].map(([k, n]) => `${k}=${n}`).join(' ')}`);
  const rel = all.map((v) => v.relevance).sort((a, b) => a - b);
  const sig = all.map((v) => v.signal).sort((a, b) => a - b);
  const q = (arr: number[], p: number) => arr[Math.floor((arr.length - 1) * p)]?.toFixed(2) ?? '-';
  line(`  relevance p10/p50/p90 = ${q(rel, 0.1)}/${q(rel, 0.5)}/${q(rel, 0.9)}`);
  line(`  signal    p10/p50/p90 = ${q(sig, 0.1)}/${q(sig, 0.5)}/${q(sig, 0.9)}`);
  line(
    `  usage: in=${outcome.usage.inputTokens} out=${outcome.usage.outputTokens} tokens, ` +
      `cost=$${outcome.usage.costUsd.toFixed(5)} ($${(outcome.usage.costUsd / Math.max(1, inputs.length) * 1000).toFixed(3)} per 1k posts)`,
  );
  const dropped = all.filter((v) => !v.keep);
  line(`  drop reasons: ${[...new Set(dropped.map((v) => v.reason ?? 'threshold'))].join(', ') || '-'}`);
  const best = [...outcome.verdicts.entries()].filter(([, v]) => v.keep).sort((a, b) => b[1].signal - a[1].signal)[0];
  if (best) {
    const post = inputs.find((p) => p.key === best[0]);
    line(`  top signal ${best[1].signal.toFixed(2)} rel ${best[1].relevance.toFixed(2)} (${best[1].kind}): ${post?.text.replace(/\s+/g, ' ').slice(0, 100)}…`);
  }

  await disconnect();
}

main().catch(async (err) => {
  console.error('\nPROBE FAILED:', err);
  await disconnect().catch(() => {});
  process.exit(1);
});
