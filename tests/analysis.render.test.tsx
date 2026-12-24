import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AnalysisBody } from '../src/client/questions/AnalysisBody.js';
import { DeletionDialogBody } from '../src/client/deletion/DeletionDialogBody.js';
import type { AnalysisView, FindingView } from '../src/shared/questions.js';

/** What the page of a question shows (#104). */

const analysis = (patch: Partial<AnalysisView> = {}): AnalysisView => ({
  id: 'ana_1',
  selectionId: 'sel_1',
  runId: 'run_1',
  createdAt: '2026-01-02T10:00:00.000Z',
  status: 'finished',
  question: 'Who speaks about the wall?',
  posts: 40,
  postsRead: 40,
  findings: 2,
  unverified: 1,
  postsWithFindings: 2,
  projectId: 'pro_1',
  projectName: 'Harbour',
  collectionId: 'col_1',
  selectionName: null,
  columns: [{ name: 'Side', description: 'for or against', type: 'list', values: ['for', 'against', 'unclear'] }],
  language: 'English',
  reader: 'test/reader',
  parts: [{ number: 1, posts: 40, state: 'read', error: null }],
  ...patch,
});

const finding = (patch: Partial<FindingView> = {}): FindingView => ({
  id: 1,
  part: 1,
  postId: 7,
  quote: 'دیوار باید ساخته شود',
  quoteStart: 0,
  quoteEnd: 21,
  translation: 'The wall has to be built',
  verified: true,
  reason: null,
  values: [{ value: 'for' }],
  channel: 'Harbour news',
  date: 1_760_000_000,
  url: 'https://t.me/harbour/7',
  ...patch,
});

const html = (a: AnalysisView, findings: FindingView[]) => renderToStaticMarkup(<AnalysisBody analysis={a} findings={findings} />);
const count = (text: string, part: string) => text.split(part).length - 1;

describe('the page of a question', () => {
  it('says that every post was read, and marks an unverified finding with one explanation', () => {
    const page = html(analysis(), [finding(), finding({ id: 2, verified: false, reason: 'not_in_post', values: [{ value: 'unclear', said: 'maybe' }] })]);
    expect(page).toContain('All 40 posts were read. 2 of them gave findings (2 findings).');
    expect(page).not.toContain('read</p><ul');
    expect(count(page, '>unverified<')).toBe(1);
    expect(count(page, 'marked “unverified”')).toBe(1);
    expect(page).toContain('The reader said “<bdi>maybe</bdi>”');
    expect(page).toContain('href="https://t.me/harbour/7"');
    expect(page).toContain('Translation');
    expect(page).toContain('<blockquote dir="auto"');
  });

  it('says before anything that was found how many posts weren’t read, and why', () => {
    const page = html(
      analysis({
        status: 'incomplete',
        postsRead: 10,
        parts: [
          { number: 1, posts: 10, state: 'read', error: null },
          { number: 2, posts: 20, state: 'failed', error: 'No answer came from OpenRouter.' },
          { number: 3, posts: 10, state: 'not_reached', error: null },
        ],
        unverified: 0,
      }),
      [finding()],
    );
    expect(page.indexOf('30 of 40 posts weren’t read')).toBeGreaterThan(0);
    expect(page.indexOf('30 of 40 posts weren’t read')).toBeLessThan(page.indexOf('gave findings'));
    expect(page).toContain('20 posts: No answer came from OpenRouter.');
    expect(page).toContain('10 posts: Their turn didn’t come.');
    expect(page).not.toContain('were read.');
    expect(page).not.toContain('unverified');
  });

  it('shows what a post and a model wrote as text, never as markup', () => {
    const page = html(analysis(), [finding({ quote: '<img src=x onerror=alert(1)>', translation: '<script>x</script>' })]);
    expect(page).not.toContain('<img');
    expect(page).not.toContain('<script');
  });

  it('offers to cancel only while it reads', () => {
    const running = html(analysis({ status: 'running', postsRead: 10, parts: [{ number: 1, posts: 40, state: 'not_reached', error: null }] }), []);
    expect(running).toContain('Reading: 10 of 40 posts read so far.');
    expect(running).toContain('Cancel');
    expect(running).not.toContain('weren’t read');
    expect(html(analysis(), [finding()])).not.toContain('Cancel');
  });
});

describe('what a deletion takes', () => {
  it('names the questions and their findings', () => {
    const page = renderToStaticMarkup(
      <DeletionDialogBody
        deletion={{
          token: 't',
          inUse: null,
          list: { kind: 'selection', id: 'sel_1', name: null, posts: 0, collections: 0, selections: [], digests: [], runs: [], otherSelections: 1, analyses: [{ id: 'ana_1', question: 'Who speaks?', findings: 3 }] },
        } as never}
      />,
    );
    expect(page).toContain('Who speaks? (3 findings)');
  });
});
