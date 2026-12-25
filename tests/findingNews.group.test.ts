import { describe, expect, it } from 'vitest';
import { groupFindings, placeOf, type Fate, type NewsFinding, type SideFacts } from '../src/server/findingNews/group.js';

const OLD = 'The quay opens in spring. The gate stays shut.';
const NEW = 'The quay opens in spring. The pier is closed.';

const f = (number: number, post: string | null, quote: string, comment: number | null = null): NewsFinding => ({
  number, post, comment, place: placeOf(post, comment), fixed: '[]', quote, excluded: false,
});
const side = (posts: Record<string, string>, more: Partial<{ read: string[]; kept: string[]; unanswered: string[]; comments: Record<string, string> }> = {}): SideFacts => ({
  posts: new Map(Object.entries(posts)),
  read: new Set(more.read ?? Object.keys(posts)),
  kept: new Set(more.kept ?? Object.keys(posts)),
  unanswered: new Set(more.unanswered ?? []),
  comments: new Map(Object.entries(more.comments ?? {})),
});
const groups = (before: NewsFinding[], now: NewsFinding[], a: SideFacts, b: SideFacts, fates: Record<string, Fate>) => {
  const marks = groupFindings(before, now, { before: a, now: b }, new Map(Object.entries(fates)));
  return { before: before.map((x) => marks.before.get(x.number)!.group), now: now.map((x) => marks.now.get(x.number)!.group) };
};

describe('the group of a finding without a counterpart', () => {
  it('is new where its post is new, and can’t be compared where the post wasn’t comparable', () => {
    const got = groups([], [f(1, 'c:1', 'quay'), f(2, 'c:2', 'quay'), f(3, null, 'quay')], side({}), side({ 'c:1': 'quay', 'c:2': 'quay' }), { 'c:1': 'new', 'c:2': 'channel_once' });
    expect(got.now).toEqual(['new_post', 'cant_post', 'cant_post']);
  });

  it('is gone where its post is no longer returned or outside the window, and only there', () => {
    const got = groups(
      [f(1, 'c:1', 'quay'), f(2, 'c:2', 'quay'), f(3, 'c:3', 'quay')], [],
      side({ 'c:1': 'quay', 'c:2': 'quay', 'c:3': 'quay' }), side({}), { 'c:1': 'gone', 'c:2': 'window', 'c:3': 'limit' },
    );
    expect(got.before).toEqual(['gone_not_returned', 'gone_window', 'cant_post']);
  });

  it('is the model’s own where the text is the same and was read twice', () => {
    const got = groups([f(1, 'c:1', 'gate stays shut')], [f(1, 'c:1', 'opens in spring')], side({ 'c:1': OLD }), side({ 'c:1': OLD }), { 'c:1': 'same' });
    expect(got).toEqual({ before: ['differently'], now: ['differently'] });
  });

  it('says what happened to the passage of an edited post', () => {
    const got = groups(
      [f(1, 'c:1', 'gate stays shut'), f(2, 'c:1', 'quay opens in spring')],
      [f(1, 'c:1', 'pier is closed')],
      side({ 'c:1': OLD }), side({ 'c:1': NEW }), { 'c:1': 'edited' },
    );
    expect(got).toEqual({ before: ['gone_edited', 'known'], now: ['new_edited'] });
    // A passage that stood in the post before and was only now taken up is no news.
    expect(groups([], [f(1, 'c:1', 'quay opens')], side({ 'c:1': OLD }), side({ 'c:1': NEW }), { 'c:1': 'edited' }).now).toEqual(['differently']);
  });

  it('doesn’t take a quote that a reader cut over the end of its sentence for an edit of the post', () => {
    const got = groups([f(1, 'c:1', 'in spring. The quay opens to every boat')], [], side({ 'c:1': `Come in spring. ${OLD.replace('in spring', 'to every boat')}` }), side({ 'c:1': OLD.replace('in spring', 'to every boat') }), { 'c:1': 'edited' });
    expect(got.before).toEqual(['known']);
    // The larger part is what the edit put in.
    expect(groups([], [f(1, 'c:1', 'in spring. The pier is closed')], side({ 'c:1': OLD }), side({ 'c:1': NEW }), { 'c:1': 'edited' }).now).toEqual(['new_edited']);
    // One changed word within a sentence is an edit, however few it is.
    expect(groups([], [f(1, 'c:1', 'The gate stays open')], side({ 'c:1': OLD }), side({ 'c:1': 'The gate stays open.' }), { 'c:1': 'edited' }).now).toEqual(['new_edited']);
  });

  it('knows nothing of a post that the filter got no answer about on the other side', () => {
    const text = { 'c:1': OLD };
    const no = side(text, { read: [], kept: [], unanswered: ['c:1'] });
    const one = [f(1, 'c:1', 'gate')];
    expect(groups([], one, no, side(text), { 'c:1': 'same' }).now).toEqual(['cant_unread']);
    expect(groups(one, [], side(text), no, { 'c:1': 'same' }).before).toEqual(['cant_unread']);
  });

  it('tells a post that isn’t kept on the other side from one that wasn’t read there', () => {
    const text = { 'c:1': OLD };
    const not = side(text, { read: [], kept: [] });
    const unread = side(text, { read: [] });
    const one = [f(1, 'c:1', 'gate')];
    expect(groups([], one, not, side(text), { 'c:1': 'same' }).now).toEqual(['new_kept']);
    expect(groups([], one, unread, side(text), { 'c:1': 'same' }).now).toEqual(['cant_unread']);
    expect(groups(one, [], side(text), not, { 'c:1': 'same' }).before).toEqual(['gone_not_kept']);
    expect(groups(one, [], side(text), unread, { 'c:1': 'same' }).before).toEqual(['cant_unread']);
  });

  it('can’t be compared where the comment wasn’t in the other set, also under a new post', () => {
    const text = { 'c:1': OLD };
    const now = side(text, { comments: { 'c:1#5': 'Too late!', 'c:1#6': 'Good.' } });
    const before = side(text, { comments: { 'c:1#6': 'Good.' } });
    expect(groups([], [f(1, 'c:1', 'Too late', 5), f(2, 'c:1', 'Good', 6)], before, now, { 'c:1': 'same' }).now).toEqual(['cant_comment', 'differently']);
    expect(groups([], [f(1, 'c:1', 'Too late', 5)], side({}), now, { 'c:1': 'new' }).now).toEqual(['cant_comment']);
  });
});
