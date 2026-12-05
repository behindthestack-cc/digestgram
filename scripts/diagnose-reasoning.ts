/**
 * Find the reasoning settings under which minimax/minimax-m4 actually returns content.
 * Uses the real writer prompts with a small slice of a stored run, to stay cheap.
 *
 * Usage: npx tsx scripts/diagnose-reasoning.ts <runId> [posts]
 */
import 'dotenv/config';
import { getConfig } from '../src/server/config.js';
import { getDb, listChannels, listPosts } from '../src/server/db.js';
import { openRouterKey } from '../src/server/secrets.js';
import { truncate } from '../src/server/util.js';
import { systemPrompt, userPrompt, type WriterInput, type WriterPost } from '../src/server/pipeline/writer.js';

const runId = process.argv[2];
const count = Number(process.argv[3] ?? 12);
if (!runId) throw new Error('usage: diagnose-reasoning.ts <runId> [posts]');

getDb();
const cfg = getConfig();
const posts = listPosts(runId, { stage: 'llm', limit: 500 }).slice(0, count);
const channels = listChannels(runId);

const writerPosts: WriterPost[] = posts.map((p) => ({
  key: `${p.channelTgId}:${p.msgId}`,
  channel: p.channelTitle ?? p.channelTgId,
  username: p.channelUsername ?? null,
  date: p.date,
  views: p.views,
  importance: 5,
  gist: truncate(p.text.replace(/\s+/g, ' '), 160),
  text: truncate(p.text, 900),
}));
const input: WriterInput = {
  projectName: 'AI и технологии (live check)',
  description: '',
  topic: 'AI and technology news and analysis',
  exclusions: 'advertising, giveaways, crypto signals',
  language: 'ru',
  windowFrom: '2026-12-01 00:00 UTC',
  windowTo: '2026-12-04 23:00 UTC',
  channels: channels.map((c) => ({ title: c.title, username: c.username, participants: c.participants })),
  posts: writerPosts,
};
const ids = new Map<string, string>();
writerPosts.forEach((p, i) => ids.set(p.key, `q${i}`));
const system = systemPrompt('ru');
const user = userPrompt(input, ids);
console.log(`${writerPosts.length} posts | system ${system.length} + user ${user.length} chars`);

const key = openRouterKey();
if (!key) throw new Error('no OpenRouter key');
const url = `${cfg.llm.baseUrl.replace(/\/$/, '')}/chat/completions`;
const base = {
  model: cfg.llm.writerModel,
  messages: [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ],
  temperature: 0.2,
  response_format: { type: 'json_object' },
};

const variants: { label: string; body: Record<string, unknown> }[] = [
  { label: 'baseline max_tokens=4000', body: { ...base, max_tokens: 4000 } },
  { label: 'reasoning.max_tokens=600, max_tokens=4000', body: { ...base, max_tokens: 4000, reasoning: { max_tokens: 600 } } },
  { label: 'reasoning.effort=low, max_tokens=4000', body: { ...base, max_tokens: 4000, reasoning: { effort: 'low' } } },
  { label: 'reasoning.enabled=false, max_tokens=4000', body: { ...base, max_tokens: 4000, reasoning: { enabled: false } } },
];

for (const variant of variants) {
  const started = Date.now();
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(variant.body),
  });
  const text = await res.text();
  const ms = Date.now() - started;
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    console.log(`\n--- ${variant.label}\nHTTP ${res.status} in ${ms} ms, non-JSON: ${text.slice(0, 200)}`);
    continue;
  }
  const choice = json?.choices?.[0];
  const message = choice?.message ?? {};
  const content = typeof message.content === 'string' ? message.content : '';
  const reasoning = typeof message.reasoning === 'string' ? message.reasoning : '';
  const usage = json?.usage ?? {};
  console.log(`\n--- ${variant.label}`);
  console.log(`HTTP ${res.status} in ${ms} ms | finish_reason=${choice?.finish_reason}`);
  console.log(
    `content=${content.length} chars | reasoning=${reasoning.length} chars | ` +
      `reasoning_tokens=${usage.completion_tokens_details?.reasoning_tokens ?? '?'} ` +
      `completion_tokens=${usage.completion_tokens ?? '?'} | cost=$${Number(usage.cost ?? 0).toFixed(5)}`,
  );
  if (json?.error) console.log(`error: ${JSON.stringify(json.error).slice(0, 300)}`);
  if (content) {
    console.log(`content head: ${content.slice(0, 160).replace(/\s+/g, ' ')}`);
    try {
      const parsed = JSON.parse(content);
      console.log(`parses as JSON: yes | title="${parsed.title}" sections=${(parsed.sections ?? []).length}`);
    } catch {
      console.log('parses as JSON: NO');
    }
  }
}
