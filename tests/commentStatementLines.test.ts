import { describe, expect, it } from 'vitest';
import { withFacts } from '../src/server/reconciler/statements.js';
import { saidByWords } from '../src/shared/analysisWords.js';
import type { Sourced } from '../src/server/reconciler/sources.js';

/**
 * The line beneath a statement counts all that it cites (#125): comments by commenters with how many
 * commenters, under one post only, and beside them those by the channel itself, an admin or a bot.
 */

type By = 'commenter' | 'channel' | 'admin' | 'bot';

const comment = (postId: number, msgId: number, by: By = 'commenter', commenter: number | null = by === 'commenter' ? msgId : null): Sourced => ({
  postId,
  channelId: '1',
  text: 'p',
  isForward: false,
  comment: { msgId, by, commenter },
});
const post = (postId: number): Sourced => ({ postId, channelId: '1', text: 'p', isForward: false });

const lineOf = (findings: Sourced[]): string | null => {
  const byNumber = new Map(findings.map((f, i) => [i + 1, f]));
  const sections = [{ title: 't', statements: [{ text: 'A.', findings: [...byNumber.keys()], takenOut: 0 }] }];
  return saidByWords(withFacts(sections, byNumber, new Set())[0]!.statements[0]!);
};

describe('the line beneath a statement', () => {
  it.each<[string, Sourced[]]>([
    ['3 comments by 2 commenters, 1 by an admin', [comment(1, 1, 'commenter', 7), comment(1, 2, 'commenter', 7), comment(1, 3, 'commenter', 8), comment(1, 4, 'admin')]],
    ['2 comments by 2 commenters, 1 by the channel itself, 1 by an admin, 2 by bots', [comment(1, 1), comment(1, 2), comment(1, 3, 'channel'), comment(1, 4, 'admin'), comment(1, 5, 'bot'), comment(1, 6, 'bot')]],
    ['1 comment by a commenter, 1 by an admin', [comment(1, 1), comment(1, 2, 'admin')]],
    ['2 comments by one commenter, 1 by a bot', [comment(1, 1, 'commenter', 7), comment(1, 2, 'commenter', 7), comment(1, 3, 'bot')]],
    ['1 comment by the channel itself', [comment(1, 1, 'channel')]],
    ['1 comment by an admin, 1 by a bot', [comment(1, 1, 'admin'), comment(1, 2, 'bot')]],
    ['5 comments under 2 posts, 1 of them by the channel itself', [comment(1, 1), comment(1, 2), comment(2, 3), comment(2, 4), comment(2, 5, 'channel')]],
    ['4 comments under 2 posts, 1 of them by the channel itself, 1 by a bot', [comment(1, 1), comment(1, 2), comment(2, 3, 'channel'), comment(2, 4, 'bot')]],
    ['2 comments under 2 posts, all by admins', [comment(1, 1, 'admin'), comment(2, 2, 'admin')]],
    ['2 comments by admins', [comment(1, 1, 'admin'), comment(1, 2, 'admin')]],
    // Of two whose number is missing nobody knows whether they are one person.
    ['2 comments under 1 post', [comment(1, 1, 'commenter', null), comment(1, 2, 'commenter', null)]],
    ['3 comments under 1 post, 1 of them by an admin', [comment(1, 1, 'commenter', 7), comment(1, 2, 'commenter', null), comment(1, 3, 'admin')]],
  ])('says “%s”', (words, findings) => {
    expect(lineOf(findings)).toBe(words);
  });

  it('counts the posts of other findings by themselves, and two findings of one comment once', () => {
    expect(lineOf([post(1), post(2), comment(1, 1), comment(1, 1), comment(1, 2, 'admin')])).toBe('2 posts · 1 comment by a commenter, 1 by an admin');
  });

  it('agrees with a plain count from the rows, under one and several posts', () => {
    let seed = 1;
    const below = (n: number) => (seed = (seed * 48_271) % 2_147_483_647) % n;
    for (let round = 0; round < 300; round++) {
      const posts = 1 + below(3);
      // A comment has one post, one kind and one author; several findings may be of it.
      const rows = Array.from({ length: 1 + below(8) }, (_, i) => {
        const by = (['commenter', 'commenter', 'channel', 'admin', 'bot'] as const)[below(5)]!;
        return comment(1 + below(posts), i + 1, by, by === 'commenter' ? below(4) : null);
      });
      const findings = [...rows, ...rows.filter(() => below(4) === 0)];

      const under = new Set(rows.map((r) => r.postId)).size;
      const of = (by: By) => rows.filter((r) => r.comment!.by === by);
      const own = of('commenter').length;
      const people = new Set(of('commenter').map((r) => r.comment!.commenter)).size;
      const others = ([['channel', 'the channel itself', 'the channel itself'], ['admin', 'an admin', 'admins'], ['bot', 'a bot', 'bots']] as const).flatMap(
        ([by, one, more]) => (of(by).length ? [{ n: of(by).length, who: of(by).length === 1 ? one : more }] : []),
      );
      const comments = (n: number) => (n === 1 ? '1 comment' : `${n} comments`);
      const listed = others.map(({ n, who }) => `${n} by ${who}`);
      let expected: string;
      if (under > 1) {
        const [first, ...rest] = others;
        const whole = `${comments(rows.length)} under ${under} posts`;
        if (!first) expected = whole;
        else if (first.n === rows.length) expected = `${whole}, all by ${first.who}`;
        else expected = [whole, `${first.n} of them by ${first.who}`, ...rest.map(({ n, who }) => `${n} by ${who}`)].join(', ');
      } else if (!own) expected = [`${comments(others[0]!.n)} by ${others[0]!.who}`, ...listed.slice(1)].join(', ');
      else if (!others.length) expected = own === 1 ? '1 comment' : people === 1 ? `${own} comments, all by one commenter` : `${own} comments by ${people} commenters`;
      else expected = [`${comments(own)} by ${own === 1 ? 'a commenter' : people === 1 ? 'one commenter' : `${people} commenters`}`, ...listed].join(', ');
      expect(lineOf(findings)).toBe(expected);
    }
  });
});
