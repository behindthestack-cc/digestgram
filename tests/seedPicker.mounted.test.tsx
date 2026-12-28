// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../src/client/api.js';
import { AppContext, type AppState } from '../src/client/appState.js';
import { NewProjectPage } from '../src/client/pages/NewProject.js';
import { SeedEditor } from '../src/client/seeds/ProjectSeeds.js';
import { mounted } from './helpers/mounted.js';

/** Silent channels among the suggestions, in the wizard and on a project's page (#59, D15). */

const at = (year: number, month: number, day: number) => new Date(year, month - 1, day, 12).getTime() / 1000;

const candidate = (username: string, lastPost: number | 'none' | null, silent: boolean, title = `Channel ${username}`) => ({
  tgId: username,
  username,
  title,
  participants: 1000,
  verified: false,
  // The server recommends no silent channel.
  recommended: !silent,
  reason: '',
  lastPost,
  silent,
});

const active = candidate('active', at(2026, 12, 27), false);
const unknown = candidate('unknown', null, false);
const quiet = candidate('quiet', at(2026, 12, 3), true, 'A channel with a very long title that has to give way on a narrow screen');
const empty = candidate('empty', 'none', true);

let candidates: ReturnType<typeof candidate>[];
let asked: Record<string, unknown>[];

const answers: Record<string, () => unknown> = {
  '/api/planner/seeds': () => ({ candidates, keywordsUsed: [], model: null }),
  // A scope check that found too little starts the wizard behind the interview.
  '/api/scope-checks/c1/prefill': () => ({ prefill: { way: 'collection', name: 'Fintech', question: 'Fintech', topicStatement: 'Fintech', seeds: [] } }),
  '/api/telegram/search?q=fin&limit=20': () => ({ results: [{ tgId: 'f', username: 'found', title: 'Found', participants: 5, verified: false }] }),
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 28, 12) });
  asked = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const answer = answers[url];
    if (!answer) throw new Error(`no answer for ${url}`);
    if (url === '/api/planner/seeds') asked.push(JSON.parse(init!.body as string));
    return new Response(JSON.stringify(answer()), { headers: { 'content-type': 'application/json' } });
  });
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const app = { status: { ready: true, config: { crawl: { lookbackHours: 720 }, llm: {} } } } as unknown as AppState;

type Page = Awaited<ReturnType<typeof mounted>>;

/** React hears a typed value only when it is set past the field's own setter. */
const type = (page: Page, label: string, value: string) =>
  page.act(() => {
    const field = page.box.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });

/** The wizard at its seed step, with a keyword in the brief: without one nothing is suggested (#260). */
async function wizard() {
  const page = await mounted(
    <AppContext.Provider value={app}>
      <NewProjectPage check="c1" />
    </AppContext.Provider>,
  );
  await type(page, 'New keyword', 'fin');
  await page.click('Add keyword');
  await page.click('Choose seed channels');
  return page;
}

const editor = (onSave: (seeds: unknown[]) => void = () => {}) =>
  mounted(
    <SeedEditor saved={[]} earlier={[]} ready hasWalkTopic={false} description="d" topic={{ topicStatement: 't', coverage: [] }} keywords={['fin']} lookbackHours={48} saving={false} error={null} onSave={onSave} onCancel={() => {}} />,
  );

const row = (page: Page, username: string) => [...page.box.querySelectorAll('button')].find((b) => b.textContent!.includes(`@${username}`) && b.textContent!.includes('subs'))!;
const chosen = (page: Page) => [...page.box.querySelectorAll('button[aria-label^="Remove "]')].map((b) => b.getAttribute('aria-label')!.slice('Remove '.length));
/** The whole note, whatever it says: a failed request shows there too. */
const note = (page: Page) => page.box.querySelector('form ~ div.bg-warn-soft')?.textContent ?? null;

describe('“Suggest from the brief” in the wizard', () => {
  it('selects the recommended channels, not the silent ones, and says when each last posted', async () => {
    candidates = [active, unknown, quiet, empty];
    const page = await wizard();
    await page.click('Suggest from the brief');

    expect(chosen(page)).toEqual(['@active', '@unknown']);
    expect(row(page, 'active').textContent).toContain('last post yesterday');
    expect(row(page, 'unknown').textContent).toContain('last post not known');
    expect(row(page, 'quiet').textContent).toContain('silent since 3 December');
    expect(row(page, 'empty').textContent).toContain('no posts');
    expect(asked[0]).toMatchObject({ keywords: ['fin'], lookbackHours: 720 });

    await page.act(() => row(page, 'quiet').click());
    expect(chosen(page)).toEqual(['@active', '@unknown', '@quiet']);
  });

  it.each([
    ['no silent channel', [active], 'Selected 1 suggested hub — add or remove freely.'],
    ['one silent channel', [active, quiet], 'Selected 1 suggested hub — add or remove freely. 1 silent channel wasn’t preselected.'],
    ['two silent channels', [active, quiet, empty], 'Selected 1 suggested hub — add or remove freely. 2 silent channels weren’t preselected.'],
    ['no clear hubs', [quiet, empty], 'No clear hubs among these results. Pick the seeds yourself or search manually. 2 silent channels weren’t preselected.'],
  ])('counts behind its note: %s', async (_, found, words) => {
    candidates = found;
    const page = await wizard();
    await page.click('Suggest from the brief');
    expect(note(page)).toBe(words);
  });

  it('sends the lookup’s channels with their last post, but not whether they are silent', async () => {
    candidates = [];
    const read = { tgId: 'r', username: 'read', title: 'Read', participants: 5, verified: false, excerpts: ['x'], lastPost: 1000 };
    await api.suggestSeeds({ description: 'd', topicStatement: 't', keywords: [], channels: [{ ...read, silent: true }], lookbackHours: 720 });
    expect(asked[0]!.channels).toEqual([read]);
  });

  it('says nothing about the last post of a channel searched for by hand', async () => {
    const page = await wizard();
    await type(page, 'Search Telegram for a channel', 'fin');
    await page.click('Search');
    expect(row(page, 'found').textContent).toBe('Found@found5 subs');
  });
});

describe('“Suggest from the brief” on a project’s page', () => {
  it('selects nothing, says when each last posted, and lets a silent channel be chosen and saved', async () => {
    candidates = [active, quiet];
    const saved = vi.fn();
    const page = await editor(saved);
    await page.click('Suggest from the brief');

    expect(chosen(page)).toEqual([]);
    expect(row(page, 'active').textContent).toContain('last post yesterday');
    expect(row(page, 'quiet').textContent).toContain('silent since 3 December');
    expect(asked[0]).toMatchObject({ lookbackHours: 48 });

    await page.act(() => row(page, 'quiet').click());
    await page.click('Save seed channels');
    expect(saved.mock.calls[0]![0]).toStrictEqual([{ tgId: 'quiet', username: 'quiet', title: quiet.title, participants: 1000 }]);
  });

  it.each([
    ['no silent channel', [active], null],
    ['one silent channel', [active, quiet], '1 of these channels is silent.'],
    ['two silent channels', [active, quiet, empty], '2 of these channels are silent.'],
  ])('has a note only for silent channels: %s', async (_, found, words) => {
    candidates = found;
    const page = await editor();
    await page.click('Suggest from the brief');
    expect(note(page)).toBe(words);
  });
});
