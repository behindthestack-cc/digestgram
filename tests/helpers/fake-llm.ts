/** Stands in for src/server/llm.ts in a server process; see preloadFakeRun.ts. No model is asked. */
import { stopIn } from './fakeStop.js';

export * from '../../src/server/llm.js';

const usage = { inputTokens: 1, outputTokens: 1, costUsd: 0.0001 };

/** Stops, if at all, at the third post of the fake channel, and never in the walk, whose topic is another. */
export const decide = async ({ state, questions }: { state: { digest_topic: string; posts: { text: string }[] }; questions: Record<string, unknown> }) => {
  if (state.digest_topic === 'Tides' && state.posts.some((p) => p.text.includes('tide gauge'))) await stopIn('jev');
  return {
    model: 'invented/jev',
    usage,
    answers: Object.fromEntries(
      Object.keys(questions).map((key) => [
        key,
        key.startsWith('rel_')
          ? { type: 'noul', noul: 0.9 }
          : key.startsWith('sig_')
            ? { type: 'score', score: 2.4, confidence: 0.9 }
            : { type: 'choice', choice: 'news', confidence: 0.9 },
      ]),
    ),
  };
};

/** No list is loaded from anywhere, so no price is known. */
export const listModels = async () => ({ chat: [], decisions: [] });

export const chat = async () => {
  await stopIn('writer');
  throw new Error('The fake model only knows how to stop in the writer.');
};
