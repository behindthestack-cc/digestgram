import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { candidates, CHANGE_COMMENTS_RULE, CHANGE_RULES, CHANGE_WORDING, KNOWN_EXAMPLES, writeRequest, type Input, type Sent } from '../src/server/findingNews/request.js';
import type { NewsGroup } from '../src/shared/findingNews.js';

const sent = (number: number, when: 'before' | 'now', group: NewsGroup, text = `word${number} harbour claim`, more: Partial<Sent> = {}): Sent => ({
  number, when, own: number, group, postId: number, channelId: `c${number % 3}`, channel: `Channel ${number % 3}`, date: 1_700_000_000 + number * 1000, quote: text, translation: '', values: [], text, isForward: false, ...more,
});
const input = (findings: Sent[], inputChars = 100_000): Input => ({
  instructions: 'Answer.', inputChars, nearDistance: 3, question: 'What?', language: 'English', columns: [],
  before: { date: '2026-01-01', postsRead: 40, channels: 3 }, now: { date: '2026-02-01', postsRead: 50, channels: 3 }, findings,
});
type Groups = { known: { postEditedSince?: { count: number; quotedOtherwise: number; otherQuote: { quote: string; quoteBefore: string }[] } } } & { new: { count: number; findings: unknown[] }[]; gone: { count: number; findings: unknown[] }[]; known: { count: number; examples: unknown[] }; readDifferently: { when: string; count: number; examples: unknown[] }[] };
const parsed = (request: { user: string }) => JSON.parse(request.user) as { groups: Groups; leftOut?: unknown };
const many = (from: number, n: number, when: 'before' | 'now', group: NewsGroup) => Array.from({ length: n }, (_, i) => sent(from + i, when, group));

describe('the request of the written answer', () => {
  it('has every new and gone finding, and of the rest numbers with a few examples', () => {
    const findings = [...many(1, 20, 'now', 'new_post'), ...many(100, 10, 'before', 'gone_window'), ...many(200, 30, 'now', 'known'), ...many(300, 9, 'now', 'differently')];
    const { request, left, named } = writeRequest(input(findings));
    const { groups } = parsed(request);
    expect(left).toBeUndefined();
    expect(groups.new[0]!.findings).toHaveLength(20);
    expect(groups.gone[0]!.findings).toHaveLength(10);
    expect(groups.known).toMatchObject({ count: 30 });
    expect(groups.known.examples).toHaveLength(KNOWN_EXAMPLES);
    expect(groups.readDifferently[1]).toMatchObject({ count: 9 });
    expect(named.size).toBe(20 + 10 + KNOWN_EXAMPLES + 3);
  });

  it('leaves out the same share of new and gone ones where it would be too long, the oldest first, and says how many', () => {
    const findings = [...many(1, 200, 'now', 'new_post'), ...many(1000, 50, 'before', 'gone_window')];
    const { request, left, named } = writeRequest(input(findings, 2_000));
    expect(request.system.length + request.user.length).toBeLessThanOrEqual(8_000);
    expect(left).toMatchObject({ ofNew: 200, ofGone: 50 });
    expect(left!.new).toBeGreaterThan(0);
    expect(left!.gone).toBeGreaterThan(0);
    expect(Math.abs(left!.new / 200 - left!.gone / 50)).toBeLessThan(0.03);
    expect(parsed(request).leftOut).toEqual(left);
    expect(named.has(200)).toBe(true);
    expect(named.has(1)).toBe(false);
  });

  it('leaves at least one of the smaller side, and still says how many there are of each reason', () => {
    const { request, left } = writeRequest(input([...many(1, 400, 'now', 'new_post'), ...many(1000, 2, 'before', 'gone_window')], 2_500));
    const { groups } = parsed(request);
    expect(left).toMatchObject({ ofNew: 400, ofGone: 2, gone: 1 });
    expect(groups.gone[0]).toMatchObject({ count: 2 });
    expect(groups.gone[0]!.findings).toHaveLength(1);
    expect(groups.new[0]).toMatchObject({ count: 400 });
    expect(groups.new[0]!.findings).toHaveLength(400 - left!.new);
  });

  it('tells a comment from what its channel says, and only then has a rule about comments', () => {
    const comment = { comment: { msgId: 7, by: 'commenter' as const, commenter: 3 } };
    const { request } = writeRequest(input([sent(1, 'now', 'new_edited', 'x harbour', comment), sent(2, 'now', 'new_post')]));
    const { groups, origins } = JSON.parse(request.user) as { groups: Groups; origins: object[] };
    expect(groups.new[0]!.findings[0]).toMatchObject({ commentBy: 'commenter', underPostOf: 'Channel 1' });
    expect(groups.new[0]!.findings[0]).not.toHaveProperty('channel');
    expect(origins[1]).toMatchObject({ findings: 1, commentFindings: 1 });
    // Nobody can be followed by a number (ADR 0004).
    expect(request.user).not.toContain('"commenter":');
    expect(request.system).toContain(CHANGE_COMMENTS_RULE);
    expect(writeRequest(input([sent(2, 'now', 'new_post')])).request.system).not.toContain('commentBy');
  });

  it('counts a known finding once, also where its pair is excluded on one side', () => {
    const { groups } = parsed(writeRequest(input([sent(1, 'before', 'known', 'a', { same: 9 }), sent(2, 'before', 'known', 'b', { same: 3 }), sent(3, 'now', 'known', 'b', { same: 2 }), sent(4, 'now', 'new_post')])).request);
    expect(groups.known.count).toBe(2);
  });

  it('gives the writer both quotes of a known finding whose post was edited, where they differ, and says how many there are', () => {
    const edited = (number: number, more: Partial<Sent> = {}) => [sent(number, 'before', 'known_edited', 'b', { same: number + 100 }), sent(number + 100, 'now', 'known_edited', 'the quay will not close', { same: number, ...more })];
    const findings = [...edited(1, { quoteBefore: 'the quay will close' }), ...edited(2), sent(3, 'before', 'known_edited', 'still said'), sent(4, 'now', 'new_post')];
    const { request, named } = writeRequest(input(findings));
    const { known } = parsed(request).groups;
    expect(known.count).toBe(3);
    expect(known.postEditedSince).toMatchObject({ count: 3, quotedOtherwise: 1, otherQuote: [{ quote: 'the quay will not close', quoteBefore: 'the quay will close' }] });
    expect(named.has(101)).toBe(true);
    expect(request.system).toContain('"quoteBefore"');
    expect(parsed(writeRequest(input([sent(1, 'now', 'known'), sent(4, 'now', 'new_post')])).request).groups.known).not.toHaveProperty('postEditedSince');
  });

  it('keeps the user’s labels apart from the time of a reading', () => {
    const { request } = writeRequest(input([sent(1, 'now', 'new_post', 'x harbour', { labels: ['before', 'now'] })]));
    expect(parsed(request).groups.new[0]!.findings[0]).toMatchObject({ labels: ['before', 'now'] });
    expect(request.system).toContain('are not the time of a reading');
  });

  it('proposes for a new finding the known one of another post that shares most words', () => {
    const findings = [
      sent(1, 'now', 'known', 'the minister resigned yesterday'),
      sent(2, 'now', 'known', 'the ferry runs again'),
      sent(3, 'now', 'new_post', 'ferry service runs again'),
      sent(4, 'now', 'new_post', 'entirely other'),
    ];
    expect(candidates(input(findings), new Set([1, 2, 3, 4])).map((g) => g.findings)).toEqual([[2, 3]]);
  });

  it('says beside sameAs whether both are of one channel, and never of a comment', () => {
    const comment = (by: number) => ({ comment: { msgId: by, by: 'commenter' as const, commenter: by }, channelId: 'c1' });
    const findings = [
      sent(1, 'now', 'known', 'a', { channelId: 'c1' }),
      sent(2, 'now', 'new_post', 'b', { channelId: 'c1' }),
      sent(3, 'now', 'new_post', 'c', { channelId: 'c2' }),
      sent(4, 'now', 'new_post', 'd', { channelId: 'c1' }),
      sent(5, 'now', 'known', 'e', comment(7)),
      sent(6, 'now', 'new_post', 'f', comment(8)),
      sent(7, 'now', 'new_post', 'g', { channelId: 'c1' }),
      sent(8, 'now', 'new_post', 'h', comment(9)),
    ];
    // Three of one known finding, a comment of a comment, a post of a comment and a comment of a post.
    const { request } = writeRequest(input(findings), new Map([[2, 1], [3, 1], [4, 1], [6, 5], [7, 5], [8, 1]]));
    const all = parsed(request).groups.new[0]!.findings as { finding: number; sameAs?: number; sameChannel?: boolean }[];
    expect(all.map((f) => [f.finding, f.sameAs, f.sameChannel])).toEqual([[2, 1, true], [3, 1, false], [4, 1, true], [6, 5, undefined], [7, 5, undefined], [8, 1, undefined]]);
    expect(request.system).toContain('that channel repeats what it said');
    expect(request.system).toContain('there is no "sameChannel"');
    expect(request.system).not.toContain('new source');
    expect(request.system).toContain('Channels that post the same text are one source.');
  });

  it('says that another channel is a further source only where code knows nothing against it', () => {
    const claim = 'the northern gate stays open through the winter';
    const known = sent(1, 'now', 'known', claim, { channelId: 'other' });
    const again = sent(9, 'now', 'new_post', 'northern gate will stay open all winter', { channelId: 'own' });
    const repeats = (...more: Sent[]) => {
      const findings = [known, ...more, again].map((f, i) => ({ ...f, number: i + 1 }));
      expect(candidates(input(findings), new Set([findings.length])).map((g) => g.findings)).toEqual([[1, findings.length]]);
      const { request } = writeRequest(input(findings), new Map([[findings.length, 1]]));
      return (parsed(request).groups.new.flatMap((g) => g.findings) as { finding: number }[]).find((f) => f.finding === findings.length);
    };
    const own = (when: 'before' | 'now', group: NewsGroup, text = claim) => sent(5, when, group, text, { channelId: 'own' });
    expect(repeats()).toMatchObject({ sameAs: 1, sameChannel: false });
    expect(repeats(own('now', 'known', 'ferry tickets cost more'))).toMatchObject({ sameChannel: false });
    // The channel said it before itself, also where that post is gone, was read differently or kept only now.
    for (const before of [own('now', 'known'), own('before', 'gone_window'), own('now', 'differently'), own('now', 'new_kept')]) {
      const entry = repeats(before);
      expect(entry).toMatchObject({ sameAs: 1 });
      expect(entry).not.toHaveProperty('sameChannel');
    }
    // Another new one of the channel doesn't make it an older source.
    expect(repeats(own('now', 'new_post', 'northern gate open'))).toMatchObject({ sameChannel: false });
    // The same text in two channels is one source.
    again.text = known.text;
    expect(repeats()).not.toHaveProperty('sameChannel');
  });

  it('gives the days on which the posts were read, and says where both are of one reading', () => {
    const findings = [sent(1, 'now', 'new_post')];
    expect(JSON.parse(writeRequest(input(findings)).request.user).times).toEqual({ before: '2026-01-01', now: '2026-02-01' });
    const once = writeRequest({ ...input(findings), oneReading: true }).request;
    expect(JSON.parse(once.user).times).toMatchObject({ oneReading: true });
    expect(once.system).toContain('from Telegram ended, not the days on which they were analysed');
    expect(once.system).toContain('"oneReading"');
  });

  it('tells the writer that the app shows the numbers of the origins', () => {
    expect(writeRequest(input([sent(1, 'now', 'new_post')])).request.system).toContain('write no statement about them alone');
  });

  it('has a number for its wording', () => {
    expect([CHANGE_WORDING, createHash('sha256').update(`${CHANGE_RULES}\n${CHANGE_COMMENTS_RULE}`).digest('hex').slice(0, 12)]).toMatchSnapshot();
  });
});
