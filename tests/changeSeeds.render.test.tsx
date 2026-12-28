// @vitest-environment happy-dom
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { NewProjectPage } from '../src/client/pages/NewProject.js';
import { ProjectSeeds } from '../src/client/seeds/ProjectSeeds.js';
import { skippedSummary } from '../src/shared/interviewAnswers.js';
import { mounted } from './helpers/mounted.js';
import { SeedChips } from '../src/client/seeds/SeedPicker.js';
import { SeedEditor } from '../src/client/seeds/ProjectSeeds.js';
import { SeedLine } from '../src/client/seeds/SeedLine.js';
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

describe('“Suggest from the brief” where the brief has no usable keyword (#260)', () => {
  /** What the app asks for suggestions; everything else is answered so that the wizard can go on. */
  function server(lookupChannels: object[] = []) {
    const suggestions: unknown[] = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const answer = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
      if (url === '/api/planner/lookup') return answer({ keywords: [], factSheet: '', sources: [], channels: lookupChannels, searchCount: 0, costUsd: 0, warnings: [], model: 'm' });
      if (url === '/api/planner/round') return answer({ done: true, summary: skippedSummary('Tide tables'), builtWithoutPlanner: false, costUsd: 0 });
      if (url === '/api/planner/seeds') suggestions.push(JSON.parse(String(init!.body)));
      return answer({ candidates: [] });
    });
    return suggestions;
  }

  const onProjectPage = async (keywords: string[]) => {
    const suggestions = server();
    const shown = await mounted(
      <ProjectSeeds saved={saved} earlier={[]} ready hasWalkTopic={false} description="d" topic={{ topicStatement: 't', coverage: [] }} keywords={keywords} save={async () => null} />,
    );
    await shown.click('Change seed channels');
    await shown.click('Suggest from the brief');
    return { ...shown, suggestions };
  };

  it.each([[[]], [[' ']], [['a', '  b ']]])('doesn’t ask on the project’s page for %j, and says why', async (keywords) => {
    const shown = await onProjectPage(keywords);
    expect(shown.suggestions).toEqual([]);
    expect(shown.text()).toContain('The brief has no keywords yet. Add some to the brief, or search by hand below.');
    await shown.leave();
    vi.unstubAllGlobals();
  });

  it('asks on the project’s page with a usable keyword, and says that nothing was found', async () => {
    const shown = await onProjectPage(['tides']);
    expect(shown.suggestions).toHaveLength(1);
    expect(shown.text()).toContain('Telegram search found nothing for these keywords.');
    await shown.leave();
    vi.unstubAllGlobals();
  });

  /** The wizard up to its seed step, by the interview or past it. */
  const inWizard = async (start: string) => {
    const shown = await mounted(<NewProjectPage />);
    const type = (field: HTMLInputElement | HTMLTextAreaElement, value: string) =>
      shown.act(() => {
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, value);
        field.dispatchEvent(new Event('input', { bubbles: true }));
      });
    await type(shown.box.querySelector('input')!, 'Tides');
    await type(shown.box.querySelector('textarea')!, 'Tide tables of the coast');
    await shown.click(start);
    await shown.click('Choose seed channels');
    await shown.click('Suggest from the brief');
    return shown;
  };

  it('doesn’t ask in the wizard after a skipped interview, and says where to add them', async () => {
    const suggestions = server();
    const shown = await inWizard('Skip, I\'ll write the brief myself');
    expect(suggestions).toEqual([]);
    expect(shown.text()).toContain('The brief has no keywords yet. Add some in the step before, or search by hand below.');
    await shown.leave();
    vi.unstubAllGlobals();
  });

  it('asks in the wizard without a keyword where the lookup found channels', async () => {
    const found = { tgId: '5', username: 'tides', title: 'Tides', participants: 5, verified: false, excerpts: [] };
    const suggestions = server([found]);
    const shown = await inWizard('Generate the interview');
    expect(suggestions).toMatchObject([{ keywords: [], channels: [found] }]);
    await shown.leave();
    vi.unstubAllGlobals();
  });
});
