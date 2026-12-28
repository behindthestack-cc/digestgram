// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProjectPage } from '../src/client/pages/Project.js';
import { mounted } from './helpers/mounted.js';

/** A refused number goes back to the stored value and says its range (#260). The server's own sentences are in projects.*.test.ts. */

const settings = { depth: 1, lookbackHours: 48, postsPerChannel: 50, maxChannelsTotal: 20, maxSimilarPerChannel: 5, language: 'en' };
const project = { id: 'prj_1', name: 'Rates watch', brief: { description: 'd', answers: [], keywords: [], topicStatement: '' }, seeds: [], settings, createdAt: '', updatedAt: '' };

/** `refusal` is what the server says to a change. */
async function page(refusal: (sent: Record<string, number>) => string | null) {
  const sent: Record<string, number>[] = [];
  let held = project;
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    if (url === '/api/projects/prj_1' && init?.method === 'PATCH') {
      const change = JSON.parse(String(init.body)).settings;
      sent.push(change);
      const error = refusal(change);
      if (error) return answer({ error }, 400);
      held = { ...held, settings: change };
      return answer({ project: held });
    }
    if (url === '/api/projects/prj_1') return answer({ project: held, runs: [], digests: [] });
    if (url.endsWith('/collections')) return answer({ collections: [], digestsWithoutSelection: [] });
    if (url.endsWith('/walk-topic-cost')) return answer({ cost: null });
    return answer({ error: 'Not there.' }, 404);
  });
  const shown = await mounted(<ProjectPage id="prj_1" />);
  /** What another tab saves: this page doesn't hear of it. */
  const saveElsewhere = (change: Partial<typeof settings>) => {
    held = { ...held, settings: { ...held.settings, ...change } };
  };
  const field = (label: string) =>
    [...shown.box.querySelectorAll('label')].find((l) => l.textContent?.startsWith(label))!.querySelector('input')!;
  return { ...shown, sent, field, saveElsewhere };
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('a number on the project’s page', () => {
  it.each([
    ['Posts per channel', '9', 'Posts per channel: from 10 to 400. Nothing was changed.', '50'],
    ['Posts per channel', '', 'Posts per channel: from 10 to 400. Nothing was changed.', '50'],
    ['Posts per channel', '10.5', 'Posts per channel: a whole number from 10 to 400. Nothing was changed.', '50'],
    ['Max channels', '', 'Max channels: from 1 to 300. Nothing was changed.', '20'],
    ['Similar per channel', '51', 'Similar per channel: from 1 to 50. Nothing was changed.', '5'],
  ])('%s refused as “%s” shows the stored value again and the range beside it', async (label, typed, sentence, stored) => {
    const shown = await page((s) => {
      if (s.maxSimilarPerChannel === 51) return 'Similar per channel: from 1 to 50.';
      if (s.postsPerChannel === 9) return 'Posts per channel: from 10 to 400.';
      return s.postsPerChannel === 10.5 ? 'Posts per channel: a whole number from 10 to 400.' : null;
    });
    await shown.enter(shown.field(label), typed);
    expect(shown.field(label).value).toBe(stored);
    expect(shown.field(label).closest('label')!.parentElement!.textContent).toContain(sentence);
    expect(shown.text().split(sentence)).toHaveLength(2);
    await shown.leave();
  });

  it('shows the value that is stored now, which another tab may have saved', async () => {
    const shown = await page(() => 'Posts per channel: from 10 to 400.');
    shown.saveElsewhere({ postsPerChannel: 70 });
    await shown.enter(shown.field('Posts per channel'), '9');
    expect(shown.field('Posts per channel').value).toBe('70');
    await shown.leave();
  });

  it('sends nothing for an untouched field and saves a good value', async () => {
    const shown = await page(() => null);
    await shown.enter(shown.field('Posts per channel'), '50');
    expect(shown.sent).toEqual([]);
    await shown.enter(shown.field('Posts per channel'), '20');
    expect(shown.sent).toEqual([{ ...settings, postsPerChannel: 20 }]);
    expect(shown.field('Posts per channel').value).toBe('20');
    await shown.leave();
  });

  it('shows what another tab saved after a save of its own, and sends nothing when it is only passed through', async () => {
    const shown = await page(() => null);
    await shown.enter(shown.field('Posts per channel'), '20');
    shown.saveElsewhere({ postsPerChannel: 70 });
    await shown.enter(shown.field('Max channels'), '30');
    expect(shown.field('Posts per channel').value).toBe('70');
    await shown.enter(shown.field('Posts per channel'), '70');
    expect(shown.sent.map((s) => [s.postsPerChannel, s.maxChannelsTotal])).toEqual([[20, 20], [70, 30]]);
    await shown.leave();
  });

  it('keeps an error that is about none of them at the top of the page', async () => {
    const shown = await page(() => 'Project not found.');
    await shown.enter(shown.field('Posts per channel'), '20');
    expect(shown.text()).toContain('Project not found.');
    expect(shown.text()).not.toContain('Nothing was changed.');
    expect(shown.field('Posts per channel').value).toBe('50');
    await shown.leave();
  });
});
