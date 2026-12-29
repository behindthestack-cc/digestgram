import { describe, expect, it } from 'vitest';
import { examplesOf } from '../../src/server/scopeCheck/examples.js';

/** The examples of a scope check (#146): which left-out posts are shown, and what of their text. */

let ids = 0;
const post = (channel: string, probability: number, text = `Text number ${++ids} about something of its own: ${'abcdefghij'[ids % 10]}${ids}.`) => ({
  postId: ++ids,
  channel,
  date: 1000,
  url: null,
  probability,
  text,
});

const shown = (parts: { text: string }[]) => parts.map((p) => p.text).join('');
const marked = (parts: { text: string; mark: boolean }[]) => parts.filter((p) => p.mark).map((p) => p.text);

describe('the examples', () => {
  it('are the best first, spread over the channels among those that are about as good', () => {
    const [a, b, c, d] = [post('North', 0.97), post('North', 0.95), post('South', 0.92), post('East', 0.6)];
    expect(examplesOf([d, c, b, a], [], 4).map((e) => e.postId)).toEqual([a.postId, c.postId, b.postId, d.postId]);
  });

  it('show no two posts with nearly the same text', () => {
    const text = 'The harbour wall was damaged in the storm and the council will pay for the repair of it this winter';
    const one = post('North', 0.9, text);
    const other = post('South', 0.9, `${text.toUpperCase()}!`);
    const third = post('East', 0.55);
    expect(examplesOf([one, other, third], [], 3).map((e) => e.postId)).toEqual([one.postId, third.postId]);
  });

  it('cut a long post to a few lines around the word, mark it, and take the text as it is', () => {
    const before = 'Nothing of note happened on the quay today. '.repeat(20);
    const after = 'The boats left as they always do. '.repeat(20);
    const [example] = examplesOf([post('North', 0.9, `${before}The DREDGER “Mole” is back. ${after}`)], ['dredger'], 1);
    expect(marked(example!.parts)).toEqual(['DREDGER']);
    expect(shown(example!.parts)).toContain('The DREDGER “Mole” is back.');
    expect(shown(example!.parts).length).toBeLessThan(400);
    expect(example).toMatchObject({ cutBefore: true, cutAfter: true });
    // What is shown stands so in the post.
    expect(`${before}The DREDGER “Mole” is back. ${after}`).toContain(shown(example!.parts));
  });

  it('begin at the beginning where no word is found, and mark words in Persian and Arabic letters', () => {
    const [plain] = examplesOf([post('North', 0.9, 'x'.repeat(1000))], ['dredger'], 1);
    expect(plain).toMatchObject({ cutBefore: false, cutAfter: true });
    expect(marked(plain!.parts)).toEqual([]);
    const [persian] = examplesOf([post('North', 0.9, 'امروز كشتي رسید.')], ['کشتی'], 1);
    expect(marked(persian!.parts)).toEqual(['كشتي']);
  });

  it('never cut a sign in two', () => {
    const [example] = examplesOf([post('North', 0.9, '👨‍👩‍👧'.repeat(200))], [], 1);
    expect(shown(example!.parts).length % '👨‍👩‍👧'.length).toBe(0);
  });

  it('begin and end between two words of a long post', () => {
    const text = 'Nothing of note happened on the quay today. '.repeat(20) + 'And then, the dredger is back. ' + 'The boats left, as they always did before. '.repeat(20);
    const [example] = examplesOf([post('North', 0.9, text)], ['dredger'], 1);
    const at = text.indexOf(shown(example!.parts));
    expect([text[at - 1], text[at + shown(example!.parts).length]]).toEqual([' ', ' ']);
  });

  it('show the text once where two marked words overlap', () => {
    const [example] = examplesOf([post('North', 0.9, 'The dredger is back.')], ['dredger', 'redge', 'dgerr'], 1);
    expect(shown(example!.parts)).toBe('The dredger is back.');
    expect(marked(example!.parts)).toEqual(['dredger']);
  });

  it('are first those the second model says match, also before a post Jev is surer of', () => {
    const confirmed = (channel: string, probability: number) => ({ ...post(channel, probability), confirmed: true });
    const [a, b, c, d] = [confirmed('North', 0.92), confirmed('North', 0.91), post('South', 0.95), confirmed('East', 0.6)];
    expect(examplesOf([c, d, b, a], [], 4).map((e) => e.postId)).toEqual([a.postId, b.postId, d.postId, c.postId]);
    // No turn of its channel puts the unconfirmed post between two confirmed ones.
    expect(examplesOf([c, b, a], [], 3).map((e) => e.postId)).toEqual([a.postId, b.postId, c.postId]);
  });
});

describe('the examples, at their edges', () => {
  const one = (text: string, words: string[] = ['dredger']) => examplesOf([post('North', 0.9, text)], words, 1)[0]!;

  it('show a post of exactly 320 characters whole', () => {
    const text = 'a'.repeat(320);
    expect(one(text)).toMatchObject({ parts: [{ text, mark: false }], cutBefore: false, cutAfter: false });
  });

  it('don’t begin with the space the cut fell on', () => {
    // The 120 characters before the word begin with a space.
    const text = `${'a'.repeat(30)} ${'b'.repeat(118)} dredger is back.`;
    expect(shown(one(text).parts).startsWith('bbb')).toBe(true);
  });

  it('keep the marked word whole and last where the text goes on without a space', () => {
    // The last space before the end of the cut is the one right after the word.
    const text = `dredger ${'x'.repeat(400)}`;
    expect(shown(one(text).parts).length).toBe(320);
  });

  it('give no empty part, before, between or after the marked words', () => {
    for (const text of ['dredger', 'The dredger', 'dredger is back', 'dredger dredger', `${'quay '.repeat(100)}dredger`]) {
      expect(one(text, ['dredger', 'redge', 'edger']).parts.filter((p) => p.text === ''), text).toEqual([]);
    }
  });

  it('takes texts that differ in 8 of the 64 bits of their hash for nearly the same, and in 9 not', () => {
    const base = 'harbour boat harbour crane buoy mast mole deck damaged rope boat buoy mast harbour deck mole quay deck tide buoy';
    const eight = base.replace('harbour', 'council');
    const nine = base.replace('quay deck tide', 'quay buoy tide');
    const of = (other: string) => examplesOf([post('North', 0.9, base), post('South', 0.8, other)], [], 2).length;
    expect([of(eight), of(nine)]).toEqual([1, 2]);
  });

  it('are no more than were asked for', () => {
    expect(examplesOf([post('North', 0.9), post('South', 0.8), post('East', 0.7)], [], 2)).toHaveLength(2);
  });
});
