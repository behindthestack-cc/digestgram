import { z } from 'zod';
import { getConfig } from './config.js';
import { chatJson } from './structuredChat.js';
import { truncate } from './util.js';
import * as tg from './telegram.js';
import type { NewPost } from './db.js';
import { Prefilter } from './pipeline/prefilter.js';
import { rankedCoverageLine, topicForProject } from './pipeline/brief.js';
import { ProofreadUnusable, proofreadDigest } from './pipeline/proofread.js';
import { resolveLanguage, sampleSystemPrompt } from './pipeline/writer.js';
import type { DigestDoc } from '../shared/types.js';
import type { SampleRequest, SampleResponse } from '../shared/planner.js';

/**
 * The sample paragraph: before a project is saved, the writer drafts one paragraph from a few
 * posts of the chosen seeds so the user can judge the brief by its output. Nothing is stored and
 * the sample is no part of any run.
 */

/** The last posts read of each seed, and how many of them the sample uses. */
export const SAMPLE_POSTS_PER_SEED = 20;
export const SAMPLE_POSTS = 5;

interface SamplePost {
  channel: string;
  post: NewPost;
}

/** Each seed's most-viewed post first, then the rest by views. */
export function chooseSamplePosts(perSeed: SamplePost[][], count = SAMPLE_POSTS): SamplePost[] {
  const byViews = (a: SamplePost, b: SamplePost) => b.post.views - a.post.views;
  const sorted = perSeed.map((posts) => [...posts].sort(byViews));
  const tops = sorted.flatMap((posts) => posts.slice(0, 1)).sort(byViews);
  const rest = sorted.flatMap((posts) => posts.slice(1)).sort(byViews);
  return [...tops, ...rest].slice(0, count);
}

/** The sample failed after the model answered: the answer was paid for, so its cost travels with the error. */
export class SampleFailed extends Error {
  constructor(
    message: string,
    readonly costUsd: number,
  ) {
    super(message);
  }
}

const SampleSchema = z.object({ paragraph: z.string().trim().min(10) });

function skipped(note: string): SampleResponse {
  return { paragraph: '', costUsd: 0, postsUsed: 0, note };
}

async function connected(): Promise<boolean> {
  try {
    return (await tg.status()).authorized;
  } catch {
    return false;
  }
}

export async function writeSample(input: SampleRequest): Promise<SampleResponse> {
  const cfg = getConfig();
  if (!(await connected())) return skipped('Telegram is not connected, so no sample was written.');

  // One prefilter for all seeds, as in a run, so duplicates across the seeds drop too.
  const prefilter = new Prefilter();
  const perSeed: SamplePost[][] = [];
  for (const s of input.seeds) {
    if (!s.username) continue;
    try {
      const ch = await tg.resolveChannel(s.username);
      const posts = await tg.fetchPosts(ch, { limit: SAMPLE_POSTS_PER_SEED, sinceUnix: 0 });
      perSeed.push(
        prefilter
          .apply(posts)
          .filter((r) => r.verdict.keep)
          .map((r) => ({ channel: ch.title, post: r.post })),
      );
    } catch (err) {
      console.warn(`[planner] sample read of @${s.username} failed:`, (err as Error).message);
    }
  }
  const chosen = chooseSamplePosts(perSeed);
  if (chosen.length === 0) return skipped('The seeds have no posts to write a sample from.');

  const language = resolveLanguage({ language: input.language, posts: chosen.map((c) => ({ text: c.post.text })) });
  // The brief fields the writer sees (ADR 0002): never the description, answers, keywords or filter rules.
  const fields = topicForProject({ name: '', brief: input.brief });
  const posts = chosen.map((c) => ({
    channel: c.channel,
    when: new Date(c.post.date * 1000).toISOString().slice(0, 16).replace('T', ' '),
    views: c.post.views,
    text: truncate(c.post.text, cfg.digest.writerPostChars),
  }));
  const user = [
    `What the reader wants: ${fields.topicStatement}`,
    rankedCoverageLine(fields),
    fields.sourceNote ? `Source note: ${fields.sourceNote}` : '',
    fields.sections.length ? `The digest is organised under these sections: ${fields.sections.join(' | ')}` : '',
  ]
    .filter(Boolean)
    .concat(['', `Posts (${posts.length}):`, JSON.stringify(posts, null, 1)])
    .join('\n');

  const res = await chatJson(
    {
      model: cfg.llm.writerModel,
      system: sampleSystemPrompt(language),
      user,
      temperature: cfg.llm.temperature,
      maxTokens: cfg.llm.writerMaxTokens,
      timeoutMs: cfg.llm.writerTimeoutMs,
      reasoningEffort: input.reasoningEffort,
    },
    SampleSchema,
    {
      repair: {
        rounds: 1,
        prompt: (failure) =>
          `${user}\n\nYour previous answer was rejected: ${
            failure.kind === 'schema' ? failure.issues.map((i) => `${i.path.join('.') || 'answer'}: ${i.message}`).join('; ') : failure.message
          }\nReturn corrected JSON only.`,
      },
    },
  );
  if (!res.ok) throw new SampleFailed('The writer model did not return a sample paragraph.', res.usage.costUsd);
  let paragraph = res.data.paragraph;
  let costUsd = res.usage.costUsd;

  if (cfg.llm.proofread) {
    const doc: DigestDoc = {
      title: '',
      subtitle: '',
      summary: '',
      themes: [],
      sections: [{ id: 'sample', heading: '', blocks: [{ type: 'paragraph', text: paragraph }] }],
      notable: [],
    };
    try {
      const proofread = await proofreadDigest(doc, { language, reasoningEffort: input.reasoningEffort });
      costUsd += proofread.usage.costUsd;
      const block = proofread.doc.sections[0]?.blocks[0];
      if (block?.type === 'paragraph') paragraph = block.text;
    } catch (err) {
      // Proofreading never fails the sample: the original paragraph stays, and a paid call still counts.
      if (err instanceof ProofreadUnusable) costUsd += err.usage.costUsd;
      console.warn('[planner] sample proofreading failed:', (err as Error).message);
    }
  }
  return { paragraph, costUsd, postsUsed: chosen.length };
}
