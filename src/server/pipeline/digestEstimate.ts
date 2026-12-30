// What a digest of each length costs, as a range: the readers' requests as they would be sent, the
// writer's posts within its budget, and the proofreading. How long a model thinks isn't known before,
// so the two ends are a model that thinks little and one that thinks for long.

import type { AppConfig } from '../config.js';
import { chatTokens } from '../questions/estimate.js';
import { readerPosts } from '../readers/split.js';
import { priceOf, tokenPrice, withTokens, type Price } from '../selections/estimate.js';
import type { PostRecord } from '../../shared/types.js';
import { DIGEST_LENGTHS, type DigestLength } from '../../shared/digestLength.js';
import type { CostRange } from '../../shared/questionForm.js';
import { moreRoom } from '../outputLimit.js';
import { valueOf } from '../../shared/snapshotValue.js';
import { selectWriterPosts } from './digestCorpus.js';
import { digestParts, digestReaderTask } from './digestTask.js';
import { digestModels, inputBudget, type DigestModels } from './digestLimits.js';
import type { DigestSnapshot } from '../snapshot.js';
import { systemPrompt } from './writer.js';

export interface EstimatePrices {
  reader: Price | null;
  writer: Price | null;
  proofread: Price | null;
}

export async function digestPrices(models: DigestModels): Promise<EstimatePrices> {
  const [reader, writer, proofread] = await Promise.all([models.reader, models.writer, models.proofread].map((m) => priceOf(m, 'chat')));
  return { reader: reader!, writer: writer!, proofread: proofread! };
}

/** The prices that count the tokens of these models on the subscription. */
const tokenPrices = ({ reader, writer, proofread }: DigestModels): EstimatePrices => ({ reader: tokenPrice(reader), writer: tokenPrice(writer), proofread: tokenPrice(proofread) });

/** The tokens of a word of the digest, with the JSON around it: from English to Persian and Arabic. */
const TOKENS_PER_WORD = { min: 1.8, max: 3.5 };
/** The writer's thinking about an answer that it finishes. Measured for 900 words: none to 13,700 tokens. */
const THINKING = { min: 2_000, max: { short: 10_000, medium: 14_000, long: 30_000 } satisfies Record<DigestLength, number> };
/**
 * A reader's answer for each post, and its thinking for each part of 12,000 characters. Measured with
 * effort low: 56, 60 and 145 tokens a post for 1,015, 360 and 67 posts, and 210 to 230 a part; with
 * medium about 900 a part.
 */
const POST_TOKENS = { min: 50, max: 150 };
const PART_THINKING = { min: 200, max: 1_000 };
/** A token of a mixed text, where there are no posts to count. */
const TOKENS_PER_CHAR = 0.5;

const UNPRICED: CostRange = { costUsd: null, costHighUsd: null };

const cost = (price: Price, input: number, output: number, requests = 1): number =>
  (input * price.prompt + output * price.completion) / 1_000_000 + requests * (price.perRequest ?? 0);

/** What the writer and the proofreader cost for `input` tokens of posts and instructions. */
function writing(cfg: AppConfig, prices: EstimatePrices, length: DigestLength, input: number, room: number): CostRange {
  if (!prices.writer || (cfg.llm.proofread && !prices.proofread)) return UNPRICED;
  const { words } = DIGEST_LENGTHS[length];
  const ends = (['min', 'max'] as const).map((end) => {
    const text = words * TOKENS_PER_WORD[end];
    const thinking = end === 'min' ? THINKING.min : THINKING.max[length];
    const proofread = cfg.llm.proofread ? cost(prices.proofread!, text, text + thinking / 4) : 0;
    // At its dearest the writer is asked twice: the default one has spent the whole room of a first
    // try on thinking in three of three digests with effort medium.
    const wasted = end === 'max' ? cost(prices.writer!, input, room) : 0;
    return wasted + cost(prices.writer!, input, Math.min(moreRoom(room), text + thinking)) + proofread;
  });
  return { costUsd: ends[0]!, costHighUsd: ends[1]! };
}

/** The writer's and the proofreader's share where the posts aren't known yet, with a full budget. */
export const writerCost = (cfg: AppConfig, prices: EstimatePrices, length: DigestLength, instructions: string | null, room: number): CostRange => {
  const input = inputBudget(cfg, length) * TOKENS_PER_CHAR + chatTokens(systemPrompt('en', { length, instructions }));
  return withTokens(writing(cfg, prices, length, input, room), writing(cfg, tokenPrices(digestModels(cfg)), length, input, room));
};

/** A digest of these posts, shaped by `snapshot`; null where a price is unknown. */
export function digestCost(
  cfg: AppConfig,
  prices: EstimatePrices,
  { snapshot, length, instructions, room, posts, unread = posts }: {
    snapshot: DigestSnapshot;
    length: DigestLength;
    instructions: string | null;
    room: number;
    posts: PostRecord[];
    /** Those the readers still have to read, where an earlier attempt read some. */
    unread?: PostRecord[];
  },
): CostRange {
  if (posts.length === 0) return { costUsd: 0, costHighUsd: 0 };
  const chosen = selectWriterPosts({ posts, channels: [], maxInputChars: inputBudget(cfg, length) });
  const input = chatTokens(JSON.stringify([chosen.full, chosen.gists], null, 1)) + chatTokens(systemPrompt('en', { length, instructions }));
  const task = digestReaderTask(snapshot);
  const parts = digestParts(snapshot, readerPosts(unread));
  const sent = parts.reduce((n, part) => n + chatTokens(task.system) + chatTokens(task.user(part)), 0);
  const priced = (at: EstimatePrices): CostRange => {
    const written = writing(cfg, at, length, input, room);
    if (written.costUsd === null || written.costHighUsd === null || !at.reader) return UNPRICED;
    const read = (end: 'min' | 'max') => cost(at.reader!, sent, unread.length * POST_TOKENS[end] + parts.length * PART_THINKING[end], parts.length);
    return { costUsd: written.costUsd + read('min'), costHighUsd: written.costHighUsd + read('max') };
  };
  const { writer, reader, proofread } = snapshot.models;
  return withTokens(priced(prices), priced(tokenPrices({ writer: valueOf(writer) ?? '', reader: valueOf(reader) ?? '', proofread: valueOf(proofread) ?? '' })));
}
