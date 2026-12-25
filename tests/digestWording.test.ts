import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { ChatOptions } from '../src/server/llm.js';
import type { ChannelRecord, PostRecord } from '../src/shared/types.js';

/**
 * What the models of a digest are asked has a number (#89), as the wording of Jev's questions has.
 * The snapshot of an analysis records it, because the texts and numbers in the code aren't in the
 * snapshot. This test notices when they change and the number doesn't.
 */

// A database of its own: asking looks for the key, which would open and convert the one of this checkout.
let dir: string;
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'digest-wording-'));
  process.env.CONFIG_PATH = path.join(dir, 'config.yaml');
  fs.writeFileSync(process.env.CONFIG_PATH, JSON.stringify({ storage: { dbPath: path.join(dir, 'app.sqlite') } }));
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const asked: ChatOptions[] = [];
vi.mock('../src/server/llm.js', async (importOriginal) => ({
  ...((await importOriginal()) as object),
  chat: vi.fn(async (opts: ChatOptions) => {
    asked.push(opts);
    // A reader says nothing of any post, so that each gets the gist the code makes.
    const text = opts.user.startsWith('{"topic"')
      ? '{"items":[]}'
      : '{"title":"Title","summary":"A summary of it.","sections":[{"id":"a","heading":"A","blocks":[{"type":"paragraph","text":"B"}]}]}';
    return { text, model: opts.model, usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 } };
  }),
}));

const post = (i: number): PostRecord => ({
  id: i, channelTgId: '1', channelTitle: 'C', channelUsername: null, msgId: i, date: 1_700_000_000 + i, text: `${i} ${'long words '.repeat(100)}`,
  views: i, forwards: 0, isForward: false, hasMedia: false, links: [], comments: 'unknown', reactions: 'unknown', url: '', prefilter: 'keep', prefilterReason: null,
  jev: { relevance: 1 - i / 50, signal: ((i * 7) % 25) / 25, kind: null, keep: true, reason: null }, llm: null,
});
const channels = Array.from({ length: 45 }, (_, i): ChannelRecord => ({
  tgId: String(i), username: null, title: `C${i}`, about: null, participants: null, depth: 0, discoveredVia: null, status: 'fetched', score: null, reason: null,
  stats: { postsFetched: 0, postsAfterPrefilter: 0, postsAfterJev: 0, meanRelevance: 0, meanSignal: 0, keptRatio: 0 },
}));

/** Everything the three models are asked about invented posts, with every limit fixed here. */
async function wording(): Promise<string> {
  const { selectWriterPosts, standInVerdict } = await import('../src/server/pipeline/digestCorpus.js');
  const { DIGEST_INSTRUCTIONS, digestTask } = await import('../src/server/pipeline/digestTask.js');
  const { readParts } = await import('../src/server/readers/read.js');
  const { splitParts } = await import('../src/server/readers/split.js');
  const { buildWriterInput, writeDigest } = await import('../src/server/pipeline/writer.js');
  const { proofreadDigest } = await import('../src/server/pipeline/proofread.js');
  const { getConfig } = await import('../src/server/config.js');
  Object.assign(getConfig().llm, { maxConcurrency: 1 });

  const full = { topicStatement: 'T', coverage: ['U', 'V'], filterRules: ['R', 'S'], sections: ['X', 'Y'], sourceNote: 'N' };
  const bare = { topicStatement: 'T', coverage: [], filterRules: [], sections: [], sourceNote: '' };
  const posts = Array.from({ length: 25 }, (_, i) => post(i));
  // A budget that holds every post, and one that leaves some to their gists and cuts none.
  for (const [fields, maxInputChars] of [[full, 100_000], [bare, 8_000]] as const) {
    const task = digestTask({ model: 'reader', temperature: 0.1, reasoningEffort: 'low', instructions: DIGEST_INSTRUCTIONS, ...fields });
    const parts = splitParts(posts.map((p) => ({ postId: p.id, channelTgId: p.channelTgId, msgId: p.msgId, channel: 'C', date: p.date, text: p.text })), { partChars: 10_000, partPosts: 10 });
    await readParts(parts, task, 1, { cancelled: () => false, charge: () => {}, sentAgain: () => {}, done: () => {} });
    const selected = selectWriterPosts({ posts: posts.map((p) => ({ ...p, llm: standInVerdict(p.text) })), channels, maxInputChars });
    const input = buildWriterInput({
      project: { name: 'P', brief: { description: '', answers: [], keywords: [], topicStatement: '' } },
      fields,
      language: 'en',
      windowFrom: 'F',
      windowTo: 'G',
      channels: selected.channels,
      posts: selected.full,
      gists: selected.gists,
    });
    const { doc } = await writeDigest({ ...input, sectionIds: [] });
    await proofreadDigest(doc, { language: 'en' });
  }
  // What the other lengths and a project's own instructions add to the writer's prompt (#112).
  const { systemPrompt } = await import('../src/server/pipeline/writer.js');
  const others = [{ length: 'short' as const }, { length: 'long' as const }, { instructions: 'Own.' }].map((shape) => systemPrompt('en', shape));
  const requests = [...asked.map(({ system, user }) => ({ system, user })), ...others];
  return createHash('sha256').update(JSON.stringify(requests)).digest('hex');
}

it('what the models of a digest are asked has the number it had when it was last changed', async () => {
  const { DIGEST_WORDING } = await import('../src/server/pipeline/digest.js');
  expect(
    { number: DIGEST_WORDING, checksum: await wording() },
    "What a digest's models are asked has changed. Raise DIGEST_WORDING in src/server/pipeline/digest.ts, then put the new number and the checksum from this failure into this test.",
  ).toEqual({ number: 4, checksum: 'ed8dcd5491b226b5ed2ef9b7c2b67b78a70db62f73ec2d3457104a3668398b32' });
  // For each of the two: three parts of at most ten posts and their fourth for the characters, the writer, the proofreader.
  const one = ['{"topic', '{"topic', '{"topic', '{"topic', 'Bubble:', '{"title'];
  expect(asked.map((o) => o.user.slice(0, 7))).toEqual([...one, ...one]);
});
