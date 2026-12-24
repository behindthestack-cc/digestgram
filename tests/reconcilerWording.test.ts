import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { patchedConfig } from './fixtures/bubble.js';
import { DEFAULT_INSTRUCTIONS, RECONCILER_TEMPERATURE, RECONCILER_WORDING } from '../src/server/reconciler/prompt.js';
import type { Evidence } from '../src/server/reconciler/reconcile.js';

/**
 * What the reconciler is asked has a number (#106), as what a reader is asked has. The snapshot of a
 * question records it, because the texts and rules in the code aren't in the snapshot. This test
 * notices when they change and the number doesn't.
 */

fs.writeFileSync(process.env.CONFIG_PATH!, patchedConfig());
vi.mock('../src/server/llm.js', async (original) => ({ ...(await original<typeof import('../src/server/llm.js')>()), chat: vi.fn() }));

const findings: Evidence[] = Array.from({ length: 60 }, (_, i) => ({
  number: i + 1,
  postId: i + 1,
  channelId: String(i % 3),
  channel: `C${i % 3}`,
  date: 1_700_000_000 + i * 9777,
  quote: `quote ${i} ${'long words '.repeat(i % 7)}`,
  translation: `translation ${i}`,
  values: [{ value: 'x' }, { value: `name ${i % 4}` }],
  text: `post ${i}`,
  isForward: false,
}));

it('what the reconciler is asked has the number it had when it was last changed', async () => {
  const { reconcile } = await import('../src/server/reconciler/reconcile.js');
  const llm = await import('../src/server/llm.js');
  const requests: unknown[] = [];
  vi.mocked(llm.chat).mockImplementation(async (opts) => {
    requests.push(opts);
    const user = JSON.parse(opts.user);
    const answer = user.sets
      ? { sets: user.sets.map((s: { set: number }) => ({ set: s.set, same: [] })) }
      : user.values
      ? { names: [] }
      : !user.findings && !user.posts
        ? { groups: [user.groups.map((g: { group: number }) => g.group)] }
        : { sections: [{ title: '', statements: [{ text: 'a', findings: [] }] }], groups: [] };
    return { model: opts.model, usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 }, text: JSON.stringify(answer) };
  });
  const asking = {
    question: 'Q',
    language: 'English',
    columns: [
      { name: 'A', description: 'a', type: 'list' as const, values: ['x', 'unclear'] },
      { name: 'B', description: 'b', type: 'text' as const, values: [] },
    ],
  };
  const settings = { model: 'm', instructions: DEFAULT_INSTRUCTIONS, temperature: RECONCILER_TEMPERATURE, reasoningEffort: 'low' as const, nearDistance: 6, concurrency: 1 };
  for (const inputChars of [100_000, 3000]) {
    await reconcile(asking, findings, { read: 70 }, { ...settings, inputChars }, { charge: () => {}, cancelled: () => false });
  }
  // All six kinds of request: the whole answer, groups of findings, spellings, groups of groups, the check of groups, and writing from groups.
  expect(new Set(requests.map((r) => (r as { system: string }).system)).size).toBe(6);
  const checksum = createHash('sha256').update(JSON.stringify(requests)).digest('hex');
  expect(
    { number: RECONCILER_WORDING, checksum },
    'What the reconciler is asked has changed. Raise RECONCILER_WORDING in src/server/reconciler/prompt.ts, then put the new number and the checksum from this failure into this test.',
  ).toEqual({ number: 2, checksum: 'a17a24424b32dc3515dc937e71f2fd3f0d694855f8dfe0951006cb92ec35c429' });
});
