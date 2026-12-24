import { describe, expect, it } from 'vitest';
import { addReactions, reactionOf, reactionParts, shares, type CountedComment } from '../src/shared/commentNumbers.js';

/** The numbers of a post's reaction (#121), worked out from the stored answers. */

const by = (over: Partial<CountedComment> = {}): CountedComment => ({ sender: 'commenter', text: true, confidence: 0.9, ...over });
const many = (n: number, over: Partial<CountedComment>) => Array.from({ length: n }, () => by(over));
const rules = { postHasText: true, hostileFrom: 0.5, sureFrom: 0.6 };

describe('the shares of a post', () => {
  it('are counts below 20 comments and percentages from 20 on', () => {
    expect(shares([12, 7, 0])).toBeNull();
    expect(shares([12, 8, 0])).toEqual([60, 40, 0]);
  });

  it('add up to 100 when rounded', () => {
    expect(shares([7, 7, 7])).toEqual([34, 33, 33]);
    expect(shares([1, 1, 28])!.reduce((a, b) => a + b)).toBe(100);
    for (let a = 0; a <= 45; a++) {
      for (let b = 0; a + b <= 45; b++) {
        const made = shares([a, b, 45 - a - b])!;
        expect(made.reduce((x, y) => x + y)).toBe(100);
        made.forEach((p, i) => expect(Math.abs(p - ([a, b, 45 - a - b][i]! * 100) / 45)).toBeLessThan(1));
      }
    }
  });
});

describe('the reaction of a post', () => {
  it('counts the stances and the hostile ones among all judged', () => {
    const r = reactionOf(
      [...many(2, { stance: 'oppose', hostile: 0.1 }), ...many(1, { stance: 'support', hostile: 0.5 }), ...many(37, { stance: 'unrelated', hostile: 0.49 })],
      rules,
    );
    expect(r).toMatchObject({ comments: 40, judged: 40, support: 1, oppose: 2, mixed: 0, unrelated: 37, hostile: 1, hostileOf: 40 });
    expect(reactionParts(r)).toEqual([
      { key: 'support', count: 1, percent: 3 },
      { key: 'oppose', count: 2, percent: 5 },
      { key: 'unrelated', count: 37, percent: 92 },
      { key: 'hostile', count: 1, percent: 3 },
    ]);
  });

  it('gives percentages of the stances from 20 comments judged for their stance, and of the hostile ones from 20 of their own', () => {
    const r = reactionOf([...many(12, { stance: 'oppose', hostile: 0 }), ...many(5, { stance: 'support', hostile: null }), ...many(3, { stance: 'unrelated', hostile: 0 })], rules);
    expect(reactionParts(r)).toEqual([
      { key: 'support', count: 5, percent: 25 },
      { key: 'oppose', count: 12, percent: 60 },
      { key: 'unrelated', count: 3, percent: 15 },
      { key: 'hostile', count: 0, percent: null },
    ]);
  });

  it('puts what was not asked into no share, and says of the rest whether an answer is there', () => {
    const answered = { stance: 'support' as const, hostile: 1 };
    const r = reactionOf(
      [
        by({ sender: 'channel', ...answered }),
        by({ sender: 'admin' }),
        by({ sender: 'bot', text: false }),
        by({ text: false }),
        by(answered),
        by({ stance: null, hostile: null }),
        by({ stance: 'oppose', hostile: null }),
        by(),
      ],
      rules,
    );
    expect(r).toMatchObject({
      comments: 8,
      judged: 2,
      support: 1,
      oppose: 1,
      hostile: 1,
      hostileOf: 1,
      without: 2,
      open: 1,
      noText: 1,
      channel: 1,
      admin: 1,
      bot: 1,
    });
  });

  it('asks only for the hostility under a post without text', () => {
    const r = reactionOf([by({ hostile: 0.9 }), by({ hostile: null }), by()], { postHasText: false, hostileFrom: 0.5, sureFrom: 0.6 });
    expect(r).toMatchObject({ judged: 1, support: 0, unrelated: 0, hostile: 1, hostileOf: 1, without: 1, open: 1 });
    expect(reactionParts(r)).toEqual([{ key: 'hostile', count: 1, percent: null }]);
  });

  it('applies the limit of what is hostile when the numbers are worked out', () => {
    const comments = [by({ stance: 'mixed', hostile: 0.6 })];
    expect(reactionOf(comments, rules).hostile).toBe(1);
    expect(reactionOf(comments, { ...rules, hostileFrom: 0.7 }).hostile).toBe(0);
  });

  it('counts a stance that Jev wasn’t sure of as unsure, a part of the whole, and the comment as judged', () => {
    const unsure = { stance: 'oppose' as const, confidence: 0.59, hostile: 0.9 };
    const r = reactionOf(
      [...many(17, { stance: 'support', hostile: 0, confidence: 0.6 }), by(unsure), by({ ...unsure, confidence: null }), by({ ...unsure, stance: 'unrelated' })],
      rules,
    );
    expect(r).toMatchObject({ judged: 20, support: 17, oppose: 0, unrelated: 0, unsure: 3, hostile: 3, hostileOf: 20, without: 0 });
    expect(reactionParts(r)).toEqual([
      { key: 'support', count: 17, percent: 85 },
      { key: 'unsure', count: 3, percent: 15 },
      { key: 'hostile', count: 3, percent: 15 },
    ]);
    // Another limit counts the same stored answers in another way.
    expect(reactionOf([by(unsure)], { ...rules, sureFrom: 0.5 })).toMatchObject({ oppose: 1, unsure: 0 });
  });

  it('shows no higher share without a side when most comments with one are under the limit', () => {
    // As real answers were: most stances for or against are unsure, few of the others.
    const comments = [
      ...many(5, { stance: 'support', confidence: 0.9 }), ...many(15, { stance: 'support', confidence: 0.4 }),
      ...many(8, { stance: 'oppose', confidence: 0.8 }), ...many(20, { stance: 'oppose', confidence: 0.5 }),
      ...many(115, { stance: 'unrelated', confidence: 0.9 }), ...many(23, { stance: 'unrelated', confidence: 0.55 }),
    ];
    const noSide = (sureFrom: number) => reactionParts(reactionOf(comments, { ...rules, sureFrom })).find((p) => p.key === 'unrelated')!.percent!;
    expect(noSide(0.6)).toBeLessThanOrEqual(noSide(0));
  });

  it('adds up over posts', () => {
    const one = reactionOf(many(12, { stance: 'oppose', hostile: 1 }), rules);
    expect(addReactions([one, one])).toEqual(reactionOf(many(24, { stance: 'oppose', hostile: 1 }), rules));
  });
});
