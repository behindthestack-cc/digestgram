import { describe, expect, it } from 'vitest';
import { examplesOf } from '../src/server/scopeCheck/examples.js';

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

