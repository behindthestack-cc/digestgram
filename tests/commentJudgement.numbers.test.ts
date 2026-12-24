/**
 * The numbers of the report of the measurement of comments (#124) on a few invented answers, worked
 * out by hand. Both posts have comments with the same numbers, as in the real sample.
 */
import { describe, expect, it } from 'vitest';
import { renderReport, summaryOf } from '../scripts/commentJudgement/report.js';
import type { Stored } from '../scripts/commentJudgement/store.js';
import type { Stance } from '../src/shared/commentNumbers.js';

/** post, n, Jev's stance, its confidence, its probability of hostile, the strong model's stance and hostile. */
const ANSWERS: [number, number, Stance, number, number, Stance, boolean][] = [
  [1, 1, 'support', 0.9, 0.1, 'support', false],
  [1, 2, 'oppose', 0.8, 0.9, 'oppose', true],
  [1, 3, 'unrelated', 0.55, 0.2, 'oppose', false],
  [1, 4, 'oppose', 0.45, 0.1, 'support', false],
  [2, 1, 'support', 0.95, 0.6, 'support', false],
  [2, 2, 'unrelated', 0.4, 0, 'unrelated', false],
  [2, 3, 'support', 0.65, 0, 'oppose', false],
  [2, 4, 'oppose', 0.7, 0, 'unrelated', false],
];

const stored: Stored = {
  format: 1,
  wording: 3,
  jevModel: 'test/jev',
  judgeModel: 'test/judge',
  hostileFrom: 0.5,
  posts: [{ post: 1, lang: 'ru' }, { post: 2, lang: 'ru' }],
  comments: ANSWERS.map(([post, n]) => ({ post, n, lang: 'ru', features: { length: 'up to 20 characters', answersComment: false, emojiOnly: false, question: false }, hasText: true, postHasText: true })),
  jev: Object.fromEntries(ANSWERS.map(([post, n, stance, confidence, hostile]) => [`${post}:${n}`, { stance, confidence, hostile }])),
  judge: Object.fromEntries(ANSWERS.map(([post, n, , , , stance, hostile]) => [`${post}:${n}`, { stance, hostile }])),
  requests: [],
};

describe('the numbers of the report', () => {
  it('pairs the two answers about each comment, of the same number under two posts too', () => {
    // Stance: the same on 4 of 8. Jev says support, oppose, unrelated 3, 3, 2 times and the strong
    // model too, so by chance they agree on (9 + 9 + 4) / 64; kappa (0.5 - 0.34375) / 0.65625.
    // Hostile: they differ on one; by chance (2·1 + 6·7) / 64; kappa (0.875 - 0.6875) / 0.3125.
    const ru = summaryOf(stored).languages.ru!;
    expect(ru).toMatchObject({ comments: 8, posts: 2, stance: { of: 8, agree: 4 }, hostile: { of: 8, agree: 7 } });
    expect(ru.stance.kappa).toBeCloseTo(0.2381, 4);
    expect(ru.hostile.kappa).toBeCloseTo(0.6, 4);
    const report = renderReport(stored);
    expect(report).toContain('| post 1 (Russian) | 2 of 4 |');
    expect(report).toContain('| post 2 (Russian) | 2 of 4 |');
  });

  it('says first how often both took a side, and shows what a limit for Jev’s confidence leaves', () => {
    const report = renderReport(stored);
    // Both say support or oppose about five: three times the same, twice the opposite.
    expect(report.split('\n## ')[0]).toContain('Of 8 comments with a stance from both, both took a side (support or oppose) on 5: the same side on 3, opposite sides on 2.');
    expect(report).toContain('| 0 | 8 | 4 of 8 | 6 | 3 | 2 |');
    expect(report).toContain('| 0.5 | 6 | 3 of 6 | 5 | 3 | 1 |');
    expect(report).toContain('| 0.6 | 5 | 3 of 5 | 5 | 3 | 1 |');
    expect(report).toContain('| 0.9 | 2 | 2 of 2 | 2 | 2 | 0 |');
  });

  it('says what the app’s limit does to the comments where Jev takes a side and to the others', () => {
    // Under 0.6: of Jev's six sides only the one of 0.45, of its two others both.
    expect(renderReport(stored)).toContain('Under 0.6, where the app says “unsure”, are 1 of the 6 comments where Jev takes a side, and 2 of the 2 others.');
    expect(renderReport(stored)).not.toContain('probably more for and against');
    // With the sure ones unrelated instead, the sides are what the limit takes away.
    const sure = Object.fromEntries(Object.entries(stored.jev).map(([key, v]) => [key, { ...v, stance: v.confidence! < 0.6 ? ('oppose' as const) : ('unrelated' as const) }]));
    expect(renderReport({ ...stored, jev: sure })).toContain('are 3 of the 3 comments where Jev takes a side, and 0 of the 5 others. So there are probably more for and against than a page shows as sure.');
  });
});
