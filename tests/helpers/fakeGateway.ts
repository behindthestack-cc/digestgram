/**
 * A fake OpenRouter at `fetch`, so that the tests see the requests as they would leave the machine.
 * Jev answers about comments by marks in their texts: "[oppose]", "[support]", "[mixed]" for the
 * stance, else unrelated, and "[unsure]" for a low confidence in it; "[hateful]" for hostility. Questions
 * of the user by "[yes]" and by an option in brackets. Nothing else is answered. Every other address
 * is asked for real, which in a test is only the app itself.
 */
import { vi } from 'vitest';
import type { CommentRequest } from '../../src/server/comments/question.js';

export interface GatewayRequest {
  url: string;
  /** As sent. */
  body: string;
  model: string;
  state: { post: string; comments: { id: string; text: string; answers?: string }[]; context?: { id: string; text: string }[] };
  questions: CommentRequest['questions'];
}

export const KEY = 'sk-or-invented-test-key-000000000000';
export const PRICE = 0.00000015;

export const stanceIn = (text: string) => (['support', 'oppose', 'mixed'] as const).find((s) => text.includes(`[${s}]`)) ?? 'unrelated';

export function fakeGateway() {
  const asked: GatewayRequest[] = [];
  const answered: string[] = [];
  const gateway = {
    asked,
    answered,
    /** A status to refuse a request with, by its number from 0; null to answer it. */
    fail: null as ((n: number, request: GatewayRequest) => number | null) | null,
    /** Runs before a request is answered. */
    before: null as ((n: number) => void | Promise<void>) | null,
    /** Changes what is answered. */
    answer: null as ((answers: Record<string, unknown>, request: GatewayRequest) => Record<string, unknown>) | null,
    reset() {
      asked.length = 0;
      answered.length = 0;
      gateway.fail = null;
      gateway.before = null;
      gateway.answer = null;
    },
    install() {
      process.env.OPENROUTER_API_KEY = KEY;
      const real = globalThis.fetch;
      vi.stubGlobal('fetch', async (url: string | URL | Request, init?: RequestInit) => {
        const address = String(url instanceof Request ? url.url : url);
        if (/^http:\/\/127\.0\.0\.1/.test(address)) return real(url, init);
        const reply = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
        if (address.includes('/models')) {
          const data = address.includes('decisions') ? [{ id: 'typesafe/jev-1.16', name: 'Jev', pricing: { prompt: String(PRICE), completion: '0' } }] : [];
          return reply({ data });
        }
        if (!address.includes('decisions')) return reply({ error: 'unexpected' }, 400);
        const body = String(init!.body);
        const parsed = JSON.parse(body) as Omit<GatewayRequest, 'url' | 'body'>;
        const request = { url: address, body, ...parsed };
        const n = asked.push(request) - 1;
        await gateway.before?.(n);
        const status = gateway.fail?.(n, request) ?? null;
        if (status !== null) return reply({ error: { message: 'refused' } }, status);
        const textOf = new Map(request.state.comments.map((c) => [c.id, c.text]));
        let answers: Record<string, unknown> = Object.fromEntries(
          Object.keys(request.questions).map((name) => {
            const [question, id] = name.split('_') as [string, string];
            const text = textOf.get(id)!;
            // A question of the user: yes where the text has "[yes]", of a choice the option the text has in brackets.
            if (question.startsWith('own')) {
              const asked = request.questions[name] as { type: string; criteria: Record<string, string> };
              if (asked.type === 'noul') return [name, { type: 'noul', noul: text.includes('[yes]') ? 0.8 : 0.1 }];
              const picked = Object.entries(asked.criteria).find(([, words]) => text.includes(`[${words}]`))?.[0] ?? 'none';
              return [name, { type: 'choice', choice: picked, confidence: 0.7 }];
            }
            if (question === 'hostile') return [name, { type: 'noul', noul: text.includes('[hateful]') ? 0.9 : 0.04 }];
            const choice = stanceIn(text);
            const confidence = text.includes('[unsure]') ? 0.4 : 0.7;
            return [name, { type: 'choice', choice, confidence, probabilities: { [choice]: confidence } }];
          }),
        );
        answers = gateway.answer?.(answers, request) ?? answers;
        const res = JSON.stringify({ model: parsed.model, answers, usage: { input_tokens: Math.round(body.length / 4), output_tokens: 0, cost: (body.length / 4) * PRICE } });
        answered.push(res);
        return new Response(res, { status: 200 });
      });
    },
  };
  return gateway;
}
