/**
 * Find the reasoning settings under which minimax/minimax-m4 actually returns content.
 * Uses the replayed writer input (the real prompts) with the first N posts of a stored run, to stay cheap.
 *
 * Usage: npx tsx scripts/diagnose-reasoning.ts <runId> [posts]
 */
import 'dotenv/config';
import { getConfig } from '../src/server/config.js';
import { exitOnRefusal, getDb } from '../src/server/db.js';
import { replayWriterInput } from '../src/server/pipeline/replay.js';
import { openRouterKey } from '../src/server/secrets.js';
import { resolveLanguage, systemPrompt, userPrompt } from '../src/server/pipeline/writer.js';

const runId = process.argv[2];
const count = Number(process.argv[3] ?? 12);
if (!runId) throw new Error('usage: diagnose-reasoning.ts <runId> [posts]');

try {
  getDb();
} catch (err) {
  exitOnRefusal(err);
}
const cfg = getConfig();
const replayed = await replayWriterInput(runId);
for (const p of replayed.provenance) console.log(`  ${p.field} = ${JSON.stringify(p.value)}  <- ${p.source}`);
const input = { ...replayed.input, posts: replayed.input.posts.slice(0, count) };
const ids = new Map<string, string>();
input.posts.forEach((p, i) => ids.set(p.key, `q${i}`));
const system = systemPrompt(resolveLanguage(input));
const user = userPrompt(input, ids);
console.log(`${input.posts.length} posts | system ${system.length} + user ${user.length} chars`);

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
