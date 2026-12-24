import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { noWaiting } from './helpers/noWaiting.js';
import { fixedChannels, fixedWindow, writerPosts } from './helpers/realProjectsOracle.js';

/**
 * The three rules the comparison of digests asked for (#112): meaning kept, a group's section, and a
 * sentence with every post worth reading, the last of them held by code with no further paid call.
 */

const { systemPrompt, writeDigest, writerFixed } = await import('../src/server/pipeline/writer.js');
const { loadConfig } = await import('../src/server/config.js');

process.env.OPENROUTER_API_KEY = 'sk-or-test';

const TEXTS = [1, 2, 3, 4, 5].map((n) => `Invented post number ${n} about the ferry timetable.`);
const input = {
  projectName: 'Bubble',
  topic: 'Topic',
  coverage: [],
  sections: [],
  sourceNote: '',
  language: 'en',
  ...fixedWindow,
  channels: fixedChannels,
  posts: writerPosts(TEXTS),
};

const q = (n: number) => ({ type: 'quote', original: TEXTS[n - 1], postId: `q${n - 1}` });
const p = (text: string) => ({ type: 'paragraph', text });

let sent = 0;
function answer(sections: unknown[], notable: unknown[] = []) {
  sent = 0;
  const content = JSON.stringify({ title: 'Ferries', subtitle: '', summary: 'A quiet week at the harbour.', themes: [], sections, notable });
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      sent++;
      const body = { choices: [{ finish_reason: 'stop', message: { content } }], usage: { prompt_tokens: 100, completion_tokens: 100, cost: 0.01 }, model: 'w/m' };
      return new Response(JSON.stringify(body), { status: 200 });
    }),
  );
}
const section = (id: string, ...blocks: unknown[]) => ({ id, heading: id, blocks });
const written = () => writeDigest(input as never);
const shape = async (id = 'notable_posts') => {
  const { doc } = await written();
  const found = doc.sections.find((s) => s.id === id);
  return found?.blocks.map((b) => (b.type === 'quote' ? `q${TEXTS.indexOf(b.text) + 1}` : 't')).join(' ');
};
const happened = section('what_happened', p('The ferry runs hourly.'));

beforeEach(() => {
  loadConfig();
  noWaiting();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'info').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the rules that stand whatever a project writes', () => {
  const RULES = [
    /refusal, condition and negation as the post has it/,
    /section named after a group holds only what that group says or what is said about it/,
    /In `notable_posts` each quote stands together with a sentence of your own/,
  ];

  it.each(RULES)('%s: once, at every length, with own instructions too, and shown beside them', (rule) => {
    for (const length of ['short', 'medium', 'long'] as const) {
      for (const instructions of [null, 'Write as a sailor.']) {
        expect(systemPrompt('en', { length, instructions }).split('\n').filter((l) => rule.test(l))).toHaveLength(1);
      }
    }
    expect(writerFixed('en').citing).toMatch(rule);
  });
});

describe('a quote of a post worth reading with no sentence of its own', () => {
  it.each([
    ['the last, after its explanations', [q(1), p('One.'), q(2), p('Two.'), q(3)], 'q1 t q2 t'],
    ['the first of two that share one', [q(1), q(2), p('Two.')], 'q2 t'],
    ['where the explanations come first', [p('One.'), q(1), p('Two.'), q(2), q(3)], 't q1 t q2'],
    ['with bullets and a callout as text', [q(1), { type: 'bullets', items: ['One.'] }, q(2), { type: 'callout', title: '', text: 'Two.' }, q(3)], 'q1 t q2 t'],
  ])('%s, is left out', async (_, blocks, kept) => {
    answer([happened, section('notable_posts', ...(blocks as unknown[]))]);
    expect(await shape()).toBe(kept);
    expect(sent).toBe(1);
  });

  it.each([
    ['there are more texts than quotes', [p('Intro.'), q(1), p('One.'), q(2), p('Two.')], 't q1 t q2 t'],
    ['the order is mixed', [p('One.'), q(1), q(2), p('Two.')], 't q1 q2 t'],
  ])('is kept where %s', async (_, blocks, kept) => {
    answer([section('notable_posts', ...(blocks as unknown[]))]);
    expect(await shape()).toBe(kept);
  });

  it('takes the section with it when nothing else is there', async () => {
    answer([happened, section('notable_posts', q(1), q(2))]);
    const { doc, leftOut } = await written();
    expect(doc.sections.map((s) => s.id)).toEqual(['what_happened']);
    expect(leftOut).toEqual(['quote at block 1 of notable_posts', 'quote at block 2 of notable_posts']);
  });

  it('stands alone in any other section', async () => {
    answer([section('what_happened', q(1), q(2))]);
    expect(await shape('what_happened')).toBe('q1 q2');
  });
});

describe('an entry of the posts worth opening', () => {
  it('is left out with an empty sentence or only quoted words, by its number', async () => {
    answer([happened], [
      { postId: 'q0', why: 'Gives the new timetable.' },
      { postId: 'q1', why: ' ' },
      { postId: 'q2', why: `«${TEXTS[2]}»` },
      { postId: 'q3', why: '"Hourly" is how the harbour puts "often".' },
      { postId: 'q4', why: `**“${TEXTS[4]}”**.` },
    ]);
    const { doc, leftOut } = await written();
    expect(doc.notable.map((n) => n.why)).toEqual(['Gives the new timetable.', '"Hourly" is how the harbour puts "often".']);
    expect(leftOut).toEqual(['entry 2 of the posts worth opening', 'entry 3 of the posts worth opening', 'entry 5 of the posts worth opening']);
    expect(sent).toBe(1);
  });
});
