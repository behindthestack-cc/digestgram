import { describe, expect, it } from 'vitest';
import { checkAnswer } from '../../src/server/questions/answer.js';
import type { Column } from '../../src/shared/questions.js';

/** What code makes of a reader's answer (#104): the model is never believed about a quote or a value. */

const columns: Column[] = [
  { name: 'Group', description: 'who', type: 'text', values: [] },
  { name: 'Position', description: 'for or against', type: 'list', values: ['for', 'Against', 'unclear'] },
];
const posts = [
  { postId: 41, text: 'The harbour union said «we support the new wall».' },
  { postId: 42, text: 'No one else spoke.' },
];
const finding = (over: Record<string, unknown> = {}) => ({
  post: 1,
  quote: 'we support the new wall',
  translation: 'we support the new wall',
  values: { Group: ' Harbour union ', Position: 'for' },
  ...over,
});
const rows = async (answer: unknown) => {
  const result = await checkAnswer(answer, { columns, posts });
  if (!result.ok) throw new Error(result.reason);
  return result.rows;
};

describe('a reader’s answer', () => {
  it('gives the stored wording and its places, the post, and the values', async () => {
    expect(await rows({ findings: [finding({ quote: '"we support   the new wall"' })] })).toEqual([
      {
        postId: 41,
        // The model's marks are one with the post's, so they belong to the stored wording.
        quote: '«we support the new wall»',
        readerQuote: null,
        quoteStart: 23,
        quoteEnd: 48,
        translation: 'we support the new wall',
        verified: true,
        reason: null,
        position: 0,
        values: [{ value: 'Harbour union' }, { value: 'for' }],
      },
    ]);
  });

  it('marks a quote that is not in the post, and keeps what the model said', async () => {
    const [row] = await rows({ findings: [finding({ quote: 'we oppose the wall', verified: true })] });
    expect(row).toMatchObject({ postId: 41, quote: 'we oppose the wall', quoteStart: null, verified: false, reason: 'not_in_post' });
  });

  it('takes the post’s passage for a quote with a slip, and keeps what the model wrote', async () => {
    const [near] = await rows({ findings: [finding({ quote: 'harbour union said «we suport the new wall»' })] });
    expect(near).toMatchObject({
      postId: 41,
      quote: 'harbour union said «we support the new wall»',
      readerQuote: 'harbour union said «we suport the new wall»',
      quoteStart: 4,
      verified: false,
      reason: 'wording_differs',
    });
  });

  it('verifies a quote that differs in form alone, and keeps what the model wrote', async () => {
    const [row] = await rows({ findings: [finding({ quote: 'Harbour union said: we support the new wall!' })] });
    expect(row).toMatchObject({ readerQuote: 'Harbour union said: we support the new wall!', verified: true, reason: null });
    expect(row!.quote).toBe('harbour union said «we support the new wall»');
  });

  it('looks for a near quote only in the post the finding names', async () => {
    const [row] = await rows({ findings: [finding({ post: 2, quote: 'The harbour union said we suport the new wall' })] });
    expect(row).toMatchObject({ postId: 42, readerQuote: null, verified: false, reason: 'not_in_post' });
  });

  it('counts a finding once when it came with and without a slip', async () => {
    const exact = finding({ quote: 'harbour union said «we support the new wall»' });
    const slipped = finding({ quote: 'harbour union said «we suport the new wall»' });
    for (const findings of [[exact, slipped], [slipped, exact]]) {
      const got = await rows({ findings });
      expect(got).toHaveLength(1);
      expect(got[0]!.readerQuote).toBeNull();
    }
    // In another form is closer to the post than nearly right.
    const formed = finding({ quote: 'Harbour union said «we support the new wall»' });
    for (const findings of [[formed, slipped], [slipped, formed]]) {
      const got = await rows({ findings: findings.map((f) => ({ ...f, translation: 't' })) });
      expect(got).toHaveLength(1);
      expect(got[0]).toMatchObject({ verified: true });
    }
  });

  it('reads no comment number where the question reads no comments', async () => {
    const [row] = await rows({ findings: [finding({ comment: 3, quote: 'never said by anyone at all' })] });
    expect(row).toMatchObject({ postId: 41, verified: false, reason: 'not_in_post' });
  });

  it('keeps what the model wrote first where two slips of one passage are one finding', async () => {
    const slips = ['harbour union said «we suport the new wall»', 'harbour union said «we support the nw wall»'];
    const got = await rows({ findings: slips.map((quote) => finding({ quote })) });
    expect(got.map((r) => r.readerQuote)).toEqual([slips[0]]);
  });

  // -1 stands beside 0: a check that only refuses 0 could count it from the end, or drop its sign.
  it.each([0, 3, -1, 1.5, '9', 'p1'])('keeps a finding of post %j without a post, unverified', async (post) => {
    const [row] = await rows({ findings: [finding({ post })] });
    expect(row).toMatchObject({ postId: null, verified: false, reason: 'not_in_part' });
  });

  it('takes a post number that is written as text', async () => {
    expect((await rows({ findings: [finding({ post: ' 2 ', quote: 'No one else' })] }))[0]).toMatchObject({ postId: 42, verified: true });
  });

  it('makes a value outside a list unclear and keeps what the model said', async () => {
    const said = async (value: unknown) => (await rows({ findings: [finding({ values: { Group: 'x', Position: value } })] }))[0]!.values[1];
    expect(await said(' against ')).toEqual({ value: 'Against' });
    expect(await said('neutral')).toEqual({ value: 'unclear', said: 'neutral' });
    expect(await said('UNCLEAR')).toEqual({ value: 'unclear' });
    expect(await said(undefined)).toEqual({ value: 'unclear' });
    expect(await said(7)).toEqual({ value: 'unclear', said: '7' });
  });

  it.each(['unclear', ' UNCLEAR ', 'unclear.', 'Unclear . '])('takes %j in a free text column for empty', async (said) => {
    const [row] = await rows({ findings: [finding({ values: { Group: said, Position: said } })] });
    expect(row!.values[0]).toEqual({ value: '' });
    // In a column with a list it is a value like the others, or else kept as what was said.
    expect(row!.values[1]!.value).toBe('unclear');
  });

  it('keeps a free text that only holds the word', async () => {
    for (const said of ['It is unclear who fired.', 'unclear, perhaps the union', 'unclear?']) {
      expect((await rows({ findings: [finding({ values: { Group: said } })] }))[0]!.values[0]).toEqual({ value: said });
    }
  });

  it('finds a column whatever the case of its name, and leaves a missing free text empty', async () => {
    const [row] = await rows({ findings: [finding({ values: { ' position ': 'for' } })] });
    expect(row!.values).toEqual([{ value: '' }, { value: 'for' }]);
    expect((await rows({ findings: [finding({ values: undefined })] }))[0]!.values[0]).toEqual({ value: '' });
    expect((await rows({ findings: [finding({ values: { Group: ['a', 'b'] } })] }))[0]!.values[0]).toEqual({ value: 'a, b' });
  });

  it('stores a finding that is repeated once, and orders by post and then by place', async () => {
    const second = finding({ post: 2, quote: 'No one else' });
    const got = await rows({ findings: [second, finding(), second, finding({ quote: 'the new wall' }), finding({ post: 9 })] });
    expect(got.map((r) => [r.postId, r.quote])).toEqual([
      [41, 'we support the new wall'],
      [41, 'the new wall'],
      [42, 'No one else'],
      [null, 'we support the new wall'],
    ]);
    expect(got.map((r) => r.position)).toEqual([0, 1, 2, 3]);
  });

  it('takes no finding for a right answer', async () => {
    expect(await rows({ findings: [] })).toEqual([]);
  });

  it.each([
    ['nothing about findings', {}],
    ['a list', []],
    ['a text', 'the tide'],
    ['findings that are no list', { findings: 'none' }],
    ['a finding that is no object', { findings: ['x'] }],
    ['a finding without a post', { findings: [finding({ post: undefined })] }],
    ['a finding without a quote', { findings: [finding({ quote: undefined })] }],
    ['a quote that is no text', { findings: [finding({ quote: 5 })] }],
    ['a finding without a translation', { findings: [finding({ translation: undefined })] }],
    ['values that are no object', { findings: [finding({ values: 'for' })] }],
    ['a value that is an object', { findings: [finding({ values: { Group: { a: 1 } } })] }],
  ])('rejects %s', async (_name, answer) => {
    expect((await checkAnswer(answer, { columns, posts })).ok).toBe(false);
  });

  it('lets the server answer others while it looks for many quotes', async () => {
    const text = 'tide and boat '.repeat(290);
    const quotes = Array.from({ length: 12 }, (_, i) => `${text.slice(0, 700 + i)}xx`);
    let others = 0;
    let checking = true;
    const other = () => {
      others++;
      if (checking) setImmediate(other);
    };
    setImmediate(other);
    const checked = await checkAnswer({ findings: quotes.map((quote) => finding({ quote })) }, { columns, posts: [{ postId: 1, text }] });
    checking = false;
    expect(checked.ok && checked.rows).toHaveLength(12);
    expect(others).toBeGreaterThan(3);
  });
});
