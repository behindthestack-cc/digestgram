import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SeedChips } from '../src/client/seeds/SeedPicker.js';
import { SeedEditor } from '../src/client/seeds/ProjectSeeds.js';
import { SeedLine } from '../src/client/seeds/SeedLine.js';
import { nameSeeds, type Naming } from '../src/client/seeds/nameSeeds.js';
import { ProjectCollectionsView } from '../src/client/collections/ProjectCollections.js';
import { earlierSeeds, isPrivateLink, searchTerm, type Seed } from '../src/shared/seeds.js';

/** Changing the seed channels of a project (#165), and saying which each collection began with. */

const seed = (tgId: string, username: string | null, title: string): Seed => ({ tgId, username, title, participants: 100 });
const persian = seed('7', null, 'نامه‌های جزر');
const saved = [seed('1', 'alpha', 'Alpha'), persian];
const nothing = () => undefined;

const editor = (props: Partial<Parameters<typeof SeedEditor>[0]> = {}) =>
  renderToStaticMarkup(
    <SeedEditor saved={saved} earlier={[]} ready hasWalkTopic={false} description="d" topic={{ topicStatement: 't', coverage: [] }} keywords={[]} saving={false} error={null} onSave={nothing} onCancel={nothing} {...props} />,
  );

describe('the editor of a project’s seed channels', () => {
  it('says before saving what changes and what stays', () => {
    const html = editor();
    expect(html).toContain('“Run now” and new collections start from these channels.');
    expect(html).toContain('Collections, digests and answers already there stay as they are');
    expect(html).toContain('a refresh of a collection uses the channels it began with');
    expect(html).toContain('collect one, change the seed channels, collect the other, then merge them');
  });

  it('says that the brief and the walk topic stay as they are', () => {
    expect(editor()).toContain('The brief stays as it is');
    expect(editor({ hasWalkTopic: true })).toContain('The brief and the walk topic stay as they are');
  });

  it('lists the saved channels, each removable, a Persian title in its own direction', () => {
    const html = editor();
    expect(html).toContain('<bdi>@alpha</bdi>');
    expect(html).toContain('<bdi>نامه‌های جزر</bdi>');
    expect(html).toContain('aria-label="Remove @alpha"');
    expect(html).toContain('Suggest from the brief');
    expect(html).toContain('Search Telegram for a channel name or topic');
  });

  it('keeps what was entered when saving failed, and says why', () => {
    const html = editor({ error: 'The server is gone.' });
    expect(html).toContain('The server is gone.');
    expect(html).toContain('@alpha');
  });

  it('doesn’t save an empty list', () => {
    const html = editor({ saved: [] });
    expect(html).toContain('At least one seed channel is needed.');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Save seed channels/s);
  });

  it('uses the wizard’s words where Telegram or OpenRouter is not set up', () => {
    expect(editor({ ready: false })).toContain('The interview and the channel search need Telegram and OpenRouter.');
    expect(editor()).not.toContain('Finish setup');
  });

  it('offers the channels of an earlier collection, without a search', () => {
    const html = editor({ earlier: [seed('9', 'gamma', 'Gamma'), seed('1', 'alpha', 'Alpha')] });
    expect(html).toContain('From earlier collections');
    const words = html.replace(/<[^>]+>/g, '');
    expect(words).toContain('Add @gamma');
    // What is chosen already is not offered again.
    expect(words).not.toContain('Add @alpha');
  });
});

describe('the chips of chosen channels', () => {
  it('name a channel without a username by its title', () => {
    expect(renderToStaticMarkup(<SeedChips channels={[{ ...persian, verified: false }]} onRemove={nothing} />)).toContain('aria-label="Remove نامه‌های جزر"');
  });
});

describe('the line that says which channels a collection began with', () => {
  it('names a few and says how many more', () => {
    const many = [1, 2, 3, 4, 5].map((n) => seed(String(n), `c${n}`, `C${n}`));
    const html = renderToStaticMarkup(<SeedLine seeds={many} />);
    expect(html.replace(/<[^>]+>/g, '')).toBe('Seed channels: @c1, @c2, @c3 and 2 more');
  });

  it('says nothing where none were recorded', () => {
    expect(renderToStaticMarkup(<SeedLine seeds={undefined} />)).toBe('');
  });
});

describe('the lines of a list of collections (#172)', () => {
  const channels = (...names: string[]) => names.map((n) => seed(n, n, n));
  const said = (n: Naming | undefined) => n && `${n.named.map((s) => s.username).join(' ')} +${n.more}`;
  const lines = (...lists: (Seed[] | undefined)[]) => nameSeeds(lists).map(said);

  it('tells three apart that no single channel tells apart', () => {
    expect(lines(channels('a', 'b', 'c', 'x', 'y'), undefined, channels('a', 'b', 'c', 'x', 'z'), channels('a', 'b', 'c', 'y', 'z'))).toEqual(['x y a +2', undefined, 'x z a +2', 'y z a +2']);
  });

  it('names the channel that the fewest of those that read alike have first', () => {
    expect(lines(channels('a', 'b', 'c', 'd', 'x'), channels('a', 'b', 'c', 'd', 'e'))).toEqual(['x a b +2', 'e a b +2']);
    const four = ['w', 'x', 'y', 'z'].map((n) => channels('a', 'b', 'c', n));
    expect(lines(...four)).toEqual(['w a b +1', 'x a b +1', 'y a b +1', 'z a b +1']);
  });

  it('lets the same channels read alike, in another order or renamed', () => {
    expect(lines(channels('a', 'b', 'c', 'd'), channels('c', 'b', 'a', 'd'))).toEqual(['a b c +1', 'c b a +1']);
    // A channel renamed between two walks is still the same one.
    expect(lines(channels('a', 'b', 'c', 'd'), [...channels('a', 'b', 'c'), seed('d', 'd_new', 'D')])).toEqual(['a b c +1', 'a b c +1']);
    // One alone reads as before.
    expect(lines(channels('b', 'a', 'd', 'c'))).toEqual(['b a d +1']);
    // In another order they read no differently, although the channels differ.
    expect(lines(channels('a', 'b', 'c', 'd'), channels('c', 'b', 'a', 'e'))).toEqual(['d a b +1', 'e a b +1']);
  });

  it('never gives two the same line unless their channels read the same', () => {
    // A small pool, so that lists often overlap; two channels of it have one title and no username.
    const pool = [...channels('a', 'b', 'c', 'd', 'e', 'f'), seed('t1', null, 'News'), seed('t2', null, 'News')];
    let state = 1;
    const below = (n: number) => (state = (state * 48271) % 2147483647) % n;
    const some = () => [...pool].sort(() => below(3) - 1).slice(0, 1 + below(pool.length));
    const names = (s: Seed[]) => s.map((x) => x.username ?? x.title).sort().join(' ');
    for (let round = 0; round < 3000; round++) {
      const start = state;
      const lists = Array.from({ length: 2 + below(6) }, () => (below(8) ? some() : undefined));
      const made = nameSeeds(lists);
      made.forEach((one, i) => {
        const list = lists[i];
        expect(one === undefined).toBe(list === undefined);
        if (!one || !list) return;
        expect(one.named.length + one.more).toBe(list.length);
        expect(one.named.every((s) => list.includes(s))).toBe(true);
        made.slice(0, i).forEach((other, j) => {
          if (!other || names(list) === names(lists[j]!)) return;
          expect(`${names(one.named)} +${one.more}`, `seed ${start}, lists ${i} and ${j}`).not.toBe(`${names(other.named)} +${other.more}`);
        });
      });
    }
  });
});

describe('what was typed to search for', () => {
  it.each([
    ['@quay_voice', 'quay_voice'],
    ['https://t.me/quay_voice', 'quay_voice'],
    ['t.me/s/quay_voice/12', 'quay_voice'],
    ['https://telegram.me/quay_voice?start=1', 'quay_voice'],
    ['  harbour news ', 'harbour news'],
  ])('reads %s as %s, so that a name and a link find the same channel', (typed, term) => {
    expect(searchTerm(typed)).toBe(term);
  });
});

describe('a link to a private channel', () => {
  it.each(['https://t.me/+AbCdEf12', 't.me/joinchat/AbCdEf12', 'https://t.me/c/1234567/89', ' https://telegram.me/+AbC '])('is known by its form: %s', (typed) => {
    expect(isPrivateLink(typed)).toBe(true);
  });
  it.each(['@quay_voice', 'https://t.me/joinery_news', 't.me/c_harbour', '+49 harbour'])('is not %s', (typed) => {
    expect(isPrivateLink(typed)).toBe(false);
  });
});

describe('the channels of earlier collections', () => {
  it('lists each once', () => {
    expect(earlierSeeds([[saved[0]!], undefined, [persian, saved[0]!]]).map((s) => s.tgId)).toEqual(['1', '7']);
  });
});

describe('the sentences of the editor', () => {
  it.each([false, true])('keep the space between their words (walk topic: %s)', (hasWalkTopic) => {
    expect(editor({ hasWalkTopic }).replace(/<[^>]+>/g, '')).toContain('other channels. To study two sides');
    expect(editor({ hasWalkTopic }).replace(/<[^>]+>/g, '')).toContain('channels it began with. The brief');
  });
});

describe('the collections of a project', () => {
  it('each say which seed channels they began with', () => {
    const one = { id: 'col_1', name: null, status: 'finished', createdAt: '2026-03-01T10:00:00.000Z', runId: 'run_1', posts: 3, channelCount: 1, window: null, selections: [], seeds: [saved[0]!] } as const;
    const html = renderToStaticMarkup(<ProjectCollectionsView runs={[]} data={{ collections: [{ ...one, seeds: [saved[0]!], selections: [] }], digestsWithoutSelection: [] }} />);
    expect(html.replace(/<[^>]+>/g, '')).toContain('Seed channels: @alpha');
  });
});
