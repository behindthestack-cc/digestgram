/** The paid steps: Jev, the second model and the search words, each through the app's own code. */
import { getConfig } from '../../src/server/config.js';
import type { GroupablePost } from '../../src/server/db/scopeChecks.js';
import { decide, listModels } from '../../src/server/llm.js';
import { buildBatches, jevSettings, type JevInput } from '../../src/server/pipeline/jev.js';
import { readPosts, type ReaderQuestion } from '../../src/server/pipeline/secondReader.js';
import { buildCheckRequest, parseCheckAnswers } from '../../src/server/scopeCheck/question.js';
import { readerSettings, readingUsd } from '../../src/server/scopeCheck/reading.js';
import { askForWords, suggestionUsd, suggestRequest } from '../../src/server/scopeCheck/suggest.js';
import { defaultReader } from '../../src/server/questions/snapshotFor.js';
import { costOfRequests, priceOf, roughTokens, type Price } from '../../src/server/selections/estimate.js';
import { chunk } from '../../src/server/util.js';
import { RESERVE, spend, type Store } from './store.js';

export interface Prices {
  jev: Price;
  chat: Price;
  reader: Price;
}

export function storedPrices(store: Store): Prices | null {
  return (store.lines().findLast((l) => l.t === 'note' && l.step === 'prices')?.prices as Prices | undefined) ?? null;
}

/** The list prices, asked once (no charge) and stored, so that later steps and the report need no request. */
export async function prices(store: Store): Promise<Prices> {
  const had = storedPrices(store);
  if (had) return had;
  await listModels();
  const settings = readerSettings();
  if (!settings) throw new Error('No second model is set.');
  const found = { jev: await priceOf(jevSettings(getConfig()).model, 'decisions'), chat: await priceOf(defaultReader(), 'chat'), reader: await priceOf(settings.model, 'chat') };
  if (!found.jev || !found.chat || !found.reader) throw new Error('A price isn’t listed, so no limit can be kept.');
  const all = found as Prices;
  store.add({ t: 'note', step: 'prices', prices: all });
  return all;
}

export interface Ask {
  ids: number[];
  batches: number;
  usd: number;
}

const inputs = (ids: number[], byId: Map<number, GroupablePost>): JevInput[] => ids.map((id) => ({ key: String(id), channel: byId.get(id)!.channel, text: byId.get(id)!.text }));

/** As the app estimates it: by the tokens of the texts, corrected by what the collection's walk was charged. */
const jevUsd = (collectionId: string, request: { state: object; questions: object }, posts: number, price: Price): number =>
  costOfRequests(collectionId, roughTokens(JSON.stringify(request.state) + JSON.stringify(request.questions)), posts, price)!;

/** What Jev is still to be asked about these posts. */
export function jevPlan(store: Store, q: string, collectionId: string, ids: number[], byId: Map<number, GroupablePost>, postQuestion: string, price: Price): Ask & { list: JevInput[][] } {
  const had = store.answers('jev', q);
  const open = ids.filter((id) => !had.has(id));
  const cfg = jevSettings(getConfig());
  const list = buildBatches(inputs(open, byId), cfg);
  return { ids: open, batches: list.length, usd: list.reduce((n, b) => n + jevUsd(collectionId, buildCheckRequest(b, postQuestion, cfg), b.length, price), 0), list };
}

export async function askJev(store: Store, q: string, collectionId: string, plan: { list: JevInput[][] }, postQuestion: string, price: Price, maxUsd: number, log: (text: string) => void) {
  const cfg = jevSettings(getConfig());
  return spend(store, {
    step: 'jev',
    q,
    items: plan.list,
    size: 1,
    idOf: (batch) => Number(batch[0]!.key),
    maxUsd,
    estimate: ([batch]) => jevUsd(collectionId, buildCheckRequest(batch!, postQuestion, cfg), batch!.length, price),
    log,
    call: async ([batch]) => {
      const req = buildCheckRequest(batch!, postQuestion, cfg);
      const res = await decide({ model: cfg.model, state: req.state, questions: req.questions });
      return {
        usd: res.usage.costUsd,
        answers: [...parseCheckAnswers(res.answers, req.keys)].map(([key, value]) => ({ id: Number(key), value })),
        more: { inputTokens: res.usage.inputTokens },
      };
    },
  });
}

/** What the second model is still to read of these posts, in the order given. */
export function readPlan(store: Store, q: string, ids: number[], byId: Map<number, GroupablePost>, postQuestion: string, price: Price): Ask {
  const settings = readerSettings()!;
  const had = store.answers('read', q);
  const open = ids.filter((id) => !had.has(id));
  const posts = open.map((id) => byId.get(id)!);
  return { ids: open, batches: Math.ceil(open.length / settings.postsPerRequest), usd: open.length ? readingUsd(posts, postQuestion, price, settings.postsPerRequest, settings.effort) : 0 };
}

export async function askReading(store: Store, q: string, ids: number[], byId: Map<number, GroupablePost>, question: ReaderQuestion, postQuestion: string, price: Price, maxUsd: number, log: (text: string) => void) {
  const settings = readerSettings()!;
  const usd = (batch: number[]) => readingUsd(batch.map((id) => byId.get(id)!), postQuestion, price, settings.postsPerRequest, settings.effort);
  let total = { asked: 0, failed: 0, stopped: false };
  for (const batch of chunk(ids, settings.postsPerRequest)) {
    const got = await spend(store, {
      step: 'read',
      q,
      items: batch,
      size: batch.length,
      maxUsd,
      estimate: usd,
      log,
      call: async (open) => {
        const posts = inputs(open, byId).map((p) => ({ key: p.key, channel: p.channel, text: p.text }));
        const out = await readPosts(posts, question, { ...settings, concurrency: 1 });
        const error = out.requests[0]?.error;
        // Billed and unreadable: paid, and the posts are asked again.
        if (error && !out.usage.costUsd) throw new Error(error);
        return {
          usd: out.usage.costUsd,
          answers: [...out.verdicts].map(([key, value]) => ({ id: Number(key), value })),
          more: { inputTokens: out.usage.inputTokens, outputTokens: out.usage.outputTokens, expectedUsd: usd(open), posts: open.length },
        };
      },
    });
    total = { asked: total.asked + got.asked, failed: total.failed + got.failed, stopped: got.stopped };
    if (got.stopped) break;
  }
  return total;
}

export const storedWords = (store: Store, q: string): string[] | null => (store.lines().findLast((l) => l.t === 'done' && l.step === 'words' && l.q === q)?.words as string[] | undefined) ?? null;

const allPosts = (byId: Map<number, GroupablePost>) => [...byId.values()];

export function wordsPlan(posts: Map<number, GroupablePost>, postQuestion: string, seed: number, price: Price) {
  const request = suggestRequest(postQuestion, allPosts(posts), seed);
  return { request, usd: suggestionUsd(request, price) };
}

/** The search words a check of this question would be given, asked once. */
export async function askWords(store: Store, q: string, plan: ReturnType<typeof wordsPlan>, maxUsd: number): Promise<string[] | null> {
  const had = storedWords(store, q);
  if (had) return had;
  if (store.spent() + RESERVE * plan.usd > maxUsd) return null;
  const id = `words-${q}-${store.lines().length}`;
  store.add({ t: 'reserve', id, step: 'words', q, usd: RESERVE * plan.usd });
  const answer = await askForWords(plan.request);
  if (answer.words === null) throw new Error(`The model gave no words: ${answer.why}`);
  store.add({ t: 'done', id, step: 'words', q, usd: answer.usage.costUsd, words: answer.words });
  return answer.words;
}
