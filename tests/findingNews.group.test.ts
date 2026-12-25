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
    expect(got).toEqual({ before: ['gone_edited', 'known_edited'], now: ['new_edited'] });
    // A passage that stood in the post before and was only now taken up is no news.
    expect(groups([], [f(1, 'c:1', 'quay opens')], side({ 'c:1': OLD }), side({ 'c:1': NEW }), { 'c:1': 'edited' }).now).toEqual(['differently']);
  });

  it('doesn’t take a quote that a reader cut over the end of its sentence for an edit of the post', () => {
    const got = groups([f(1, 'c:1', 'in spring. The quay opens to every boat')], [], side({ 'c:1': `Come in spring. ${OLD.replace('in spring', 'to every boat')}` }), side({ 'c:1': OLD.replace('in spring', 'to every boat') }), { 'c:1': 'edited' });
    expect(got.before).toEqual(['known_edited']);
    // The larger part is what the edit put in.
    expect(groups([], [f(1, 'c:1', 'in spring. The pier is closed')], side({ 'c:1': OLD }), side({ 'c:1': NEW }), { 'c:1': 'edited' }).now).toEqual(['new_edited']);
    // One changed word within a sentence is an edit, however few it is.
    expect(groups([], [f(1, 'c:1', 'The gate stays open')], side({ 'c:1': OLD }), side({ 'c:1': 'The gate stays open.' }), { 'c:1': 'edited' }).now).toEqual(['new_edited']);
  });

  it('takes a number that changed for news, whatever digits and signs it is written with', () => {
    const told = (was: string, is: string, quoted = [was, is]) =>
      groups([f(1, 'c:1', quoted[0]!)], [f(1, 'c:1', quoted[1]!)], side({ 'c:1': was }), side({ 'c:1': is }), { 'c:1': 'edited' });
    const news = { before: ['gone_edited'], now: ['new_edited'] };
    const known = { before: ['known_edited'], now: ['known_edited'] };
    expect(told('On Monday 12 people came to the quay', 'On Monday 40 people came to the quay')).toEqual(news);
    expect(told('روز دوشنبه ۱۲ نفر به اسکله آمدند', 'روز دوشنبه ۴۰ نفر به اسکله آمدند')).toEqual(news);
    expect(told('روز دوشنبه ۱۲ نفر به اسکله آمدند', 'روز دوشنبه ١٢ نفر به اسکله آمدند')).toEqual(known);
    expect(told('Some 12,000 boats, 2.5 % of all, lie at the quay', 'Some 12 000 boats, 2,5 % of all, lie at the quay')).toEqual(known);
    // The other version has the number elsewhere.
    expect(told('Then 12 people came to the quay', 'Then people came to the quay, all 12 of them')).toEqual(known);
    // Code can't see what a word turns round, so the finding says that its post was edited.
    expect(told('The council will close the quay', 'The council will not close the quay')).toEqual(known);
  });

  it('looks at the sentence where only one of two quotes has the number, and at no other sentence', () => {
    const [was, is] = ['On Monday 12 people came to the quay. The gate stays shut.', 'On Monday 40 people came to the quay. The gate stays shut.'];
    const told = (a: string, b: string) => groups([f(1, 'c:1', a)], [f(1, 'c:1', b)], side({ 'c:1': was }), side({ 'c:1': is }), { 'c:1': 'edited' });
    expect(told('12 people came to the quay', 'people came to the quay')).toEqual({ before: ['gone_edited'], now: ['new_edited'] });
    expect(told(was, 'The gate stays shut')).toEqual({ before: ['gone_edited'], now: ['differently'] });
    // Neither quote says a number.
    expect(told('people came to the quay', 'came to the quay')).toEqual({ before: ['known_edited'], now: ['known_edited'] });
    expect(told('The gate stays shut', 'The gate stays shut')).toEqual({ before: ['known_edited'], now: ['known_edited'] });
  });

  it('leaves a post with the same text alone, and a number that a reader made up', () => {
    const text = 'On Monday 12 people came to the quay';
    const told = (is: string, a: string, b: string) => groups([f(1, 'c:1', a)], [f(1, 'c:1', b)], side({ 'c:1': text }), side({ 'c:1': is }), { 'c:1': is === text ? 'same' : 'edited' });
    expect(told(text, 'On Monday 12 people came to the quay', 'On Monday people came to the quay')).toEqual({ before: ['known'], now: ['known'] });
    expect(told(text, 'On Monday 13 people came to the quay', text)).toEqual({ before: ['known'], now: ['known'] });
    expect(told(`${text}.`, 'On Monday 13 people came to the quay', text)).toEqual({ before: ['known_edited'], now: ['known_edited'] });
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
