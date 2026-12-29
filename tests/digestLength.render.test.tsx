import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RunNow } from '../src/client/RunNow.js';
import { WriteDigestForm } from '../src/client/digests/WriteDigest.js';
import { DigestInstructions } from '../src/client/project/DigestInstructions.js';
import { PromptList } from '../src/client/prompts/PromptList.js';
import { followCost } from '../src/shared/followCost.js';
import type { DigestPromptView } from '../src/shared/digestLength.js';
import type { SelectionDetail } from '../src/shared/collections.js';
import type { RunSummary } from '../src/shared/types.js';

/** The pages where a digest's length is chosen and its instructions are changed (#112). */

const view: DigestPromptView = {
  length: 'long',
  choices: [
    { length: 'short', costUsd: 0.01, costHighUsd: 0.02 },
    { length: 'medium', costUsd: 0.02, costHighUsd: 0.05 },
    { length: 'long', costUsd: 0.05, costHighUsd: 0.15, warning: 'the-model writes at most 8,000 tokens.' },
  ],
  original: 'The original text.',
  own: null,
  fixed: { citing: 'Quote only the posts.', form: 'Return JSON only.' },
  wording: 4,
};
const selection = { id: 'sel_1', stages: { kept: 12 }, digests: [], snapshot: null } as unknown as SelectionDetail;
const html = (node: React.ReactElement) => renderToStaticMarkup(node);

describe('where a digest is started', () => {
  it('offers the project’s last length with its cost and what to know about it', () => {
    const page = html(<WriteDigestForm selection={selection} primary view={view} />);
    expect(page).toMatch(/<option value="long" selected="">Long, about 2,500 words<\/option>/);
    expect(page).toContain('$0.05 to $0.15');
    expect(page).toContain('writes at most 8,000 tokens');
    expect(page).toContain('Write digest');
    // Since 0.6.0 every kept post is read; only the writer chooses.
    expect(page).toContain('every one is read, the most important in full');
  });

  it('says on the Claude subscription the tokens, before writing and before “Run now”', () => {
    const onClaude: DigestPromptView = { ...view, subscription: true, choices: [{ length: 'long', costUsd: 0, costHighUsd: 0, tokens: 41_000, tokensHigh: 88_000 }] };
    const page = html(<WriteDigestForm selection={selection} primary view={onClaude} />);
    expect(page).toContain('It takes about 41,000 to 88,000 tokens on your Claude subscription; nothing is read from Telegram.');
    expect(page).not.toContain('$');
    const run = html(<RunNow lookbackHours={24} thenRun="digest" prompts={[]} digest={onClaude} onStart={() => undefined} />);
    expect(run).toContain('Writing the digest takes up to about 88,000 tokens on your Claude subscription');
  });

  it('offers it with “Run now” only where the digest follows', () => {
    const run = (thenRun: string) => html(<RunNow lookbackHours={24} thenRun={thenRun} prompts={[]} digest={view} onStart={() => undefined} />);
    expect(run('digest')).toContain('Long, about 2,500 words');
    expect(run('digest')).toContain('Writing the digest costs up to about $0.15');
    expect(run('nothing')).not.toContain('about 2,500 words');
  });

  it('takes the cost of earlier runs from digests of the same length', () => {
    const run = (cost: number, digestLength?: 'long') =>
      ({ status: 'done', kind: 'digest', stats: { reading: {}, digestLength, cost: { totalUsd: cost } } }) as unknown as RunSummary;
    const runs = [run(0.2, 'long'), run(0.03)];
    expect(followCost(runs, 'digest', 'long')).toMatchObject({ min: 0.2, max: 0.2 });
    expect(followCost(runs, 'digest', 'medium')).toMatchObject({ min: 0.03, max: 0.03 });
    expect(followCost(runs, 'digest', 'short')).toBeNull();
  });
});

describe('a project’s digest instructions', () => {
  const card = (own: string | null) => html(<DigestInstructions view={{ ...view, own }} saving={false} onSave={() => undefined} />);

  it('start from the original, with what the app adds beside them', () => {
    const page = card(null);
    expect(page).toContain('>The original text.</textarea>');
    expect(page).toContain('Quote only the posts.');
    expect(page).toContain('Return JSON only.');
    expect(page).not.toContain('Back to the original');
    expect(page).not.toContain('Difference from the original');
  });

  it('offer the way back and show the difference once they are the project’s own, also when empty', () => {
    const page = card('My own.');
    expect(page).toContain('Back to the original');
    expect(page).toContain('Difference from the original');
    expect(card('')).toContain('Back to the original');
  });
});

it('the digest is listed among the prompts that come with the app, and leads to starting one', () => {
  const page = html(<PromptList prompts={[]} digest={{ id: 'digest', name: 'Digest', description: 'Sums up.', wording: 4 }} />);
  expect(page).toContain('Wording 4');
  expect(page).toContain('href="#/projects"');
});
