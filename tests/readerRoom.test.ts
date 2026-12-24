import { describe, expect, it } from 'vitest';
import { moreRoom } from '../src/server/outputLimit.js';
import { readerMaxTokens } from '../src/server/readers/limits.js';
import type { ReaderPost } from '../src/server/readers/split.js';
import { roughTokens } from '../src/server/selections/estimate.js';

/**
 * The output limit of a reader's request (#104) holds the answers that a part can rightly get,
 * counted with the weights that Jev's charges gave (selections/estimate.ts).
 */

const THINKING = 3_000;
const PERSIAN = 'آب دریا امروز پایین رفت و مردم کنار دیوار بندر جمع شدند و گفتند این دیوار باید بماند ';
const ENGLISH = 'The sea went down today and people gathered at the harbour wall and said that it has to stay ';
const long = (text: string, length: number) => text.repeat(Math.ceil(length / text.length)).slice(0, length);
const COLUMNS = ['گروه', 'موضع', 'هدف', 'لحن', 'مکان', 'زمان'];

const posts = (n: number, length: number): ReaderPost[] =>
  Array.from({ length: n }, (_, i) => ({ postId: i, channelTgId: 'c', msgId: i, channel: 'یادداشت‌های بندر', date: 1_760_000_000, text: long(PERSIAN, length) }));

/** The tokens of an answer with one finding for each piece of `quoted` letters of every post. */
const answerTokens = (part: ReaderPost[], quoted: number, columns: number) =>
  THINKING +
  roughTokens(
    JSON.stringify({
      findings: part.flatMap((p, i) =>
        Array.from({ length: Math.floor(p.text.length / quoted) }, () => ({
          post: i + 1,
          quote: long(PERSIAN, quoted),
          translation: long(ENGLISH, quoted * 1.1),
          values: Object.fromEntries(COLUMNS.slice(0, columns).map((name) => [name, 'اتحادیه بندر'])),
        })),
      ),
    }),
  );

describe('the output limit of a reader', () => {
  it.each([
    ['100 short posts that all give a finding', posts(100, 90), 90, 3],
    ['100 short posts that all give a finding, with six columns', posts(100, 90), 90, 6],
    ['100 posts of two lines that all give a finding', posts(100, 200), 200, 3],
  ])('holds the answer to %s, at the latest with twice the room', (_name, part, quoted, columns) => {
    expect(answerTokens(part, quoted, columns)).toBeLessThan(moreRoom(readerMaxTokens(part, columns)));
  });

  // Asking again is paid for twice.
  it.each([
    ['one post as long as Telegram allows, quoted from end to end', posts(1, 4096), 400, 3],
    ['a few short posts, as in a last part', posts(4, 120), 120, 6],
    ['30 short posts that all give a finding', posts(30, 90), 90, 6],
  ])('holds the answer to %s at once', (_name, part, quoted, columns) => {
    expect(answerTokens(part, quoted, columns)).toBeLessThan(readerMaxTokens(part, columns));
  });

  it('can always be doubled, and grows with the length, the posts and the columns', () => {
    expect(readerMaxTokens(posts(100, 400), 12)).toBe(16_000);
    expect(moreRoom(readerMaxTokens(posts(100, 400), 12))).toBe(32_000);
    const small = readerMaxTokens(posts(5, 100), 1);
    expect(small).toBeLessThan(16_000);
    for (const [part, columns] of [[posts(5, 200), 1], [posts(6, 100), 1], [posts(5, 100), 2]] as const) expect(readerMaxTokens(part, columns)).toBeGreaterThan(small);
  });
});
