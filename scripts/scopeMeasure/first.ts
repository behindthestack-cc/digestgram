/**
 * The answers of the first real check of the question (#145, #147), paid then and counted here as
 * stored: Jev's about 1,500 posts and the second model's readings.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { Inputs } from './inputs.js';
import type { Store } from './store.js';

export function importFirst(store: Store, inputs: Inputs): void {
  if (store.lines().some((l) => l.id === 'first-jev')) return;
  const read = <T>(file: string): T => JSON.parse(fs.readFileSync(path.join(inputs.plan.first, file), 'utf8')) as T;
  const check = read<{ postQuestion: string; seed: number }>('check.json');
  if (check.postQuestion !== inputs.postQuestion) throw new Error('The stored answers are of another question for the posts.');
  const answers = read<{ posts: { postId: number; probability: number | null }[] }>('answers.json');
  if (answers.posts.some((p) => !inputs.past.has(p.postId))) throw new Error('The stored answers are of other posts.');
  store.add({ t: 'done', id: 'first-jev', step: 'jev', q: 'q1', usd: 0, answers: answers.posts.map((p) => ({ id: p.postId, value: p.probability })) });
  const readings = read<{ verdicts: [number, boolean][] }>('reader/reads.json');
  store.add({ t: 'done', id: 'first-read', step: 'read', q: 'q1', usd: 0, answers: readings.verdicts.map(([id, value]) => ({ id, value })) });
}
