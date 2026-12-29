import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { AnsweredRounds, DescribeStep, RoundBusy, InterviewSummaryEditor, LookupPanel, OpenRound, RoundFailure } from '../src/client/Interview.js';
import { recordCorrection, skippedSummary, initialDraft, setOwnAnswer, doesntMatter, recordRound } from '../src/shared/interviewAnswers.js';
import type { LookupResult, RoundQuestion } from '../src/shared/planner.js';

const noop = () => {};

const LOOKUP: LookupResult = {
  keywords: ['fintech'],
  factSheet: 'Fintech facts.',
  sources: [
    { url: 'https://example.com/a', title: 'Fintech overview', content: '' },
    { url: 'https://example.com/b', title: 'Payments law', content: '' },
  ],
  channels: [
    { tgId: '1', username: 'fintechde', title: 'Fintech DE', participants: 12000, verified: false, excerpts: ['x'], lastPost: null, silent: false },
    { tgId: '2', username: null, title: 'Payments Daily', participants: null, verified: false, excerpts: [], lastPost: null, silent: false },
  ],
  searchCount: 3,
  costUsd: 0.0123,
  warnings: [],
  model: 'planner/model',
};

const Q_LANG: RoundQuestion = {
  id: 'language',
  question: 'Which language should the digest be written in?',
  kind: 'choice',
  options: ['en', 'de', 'uk'],
  recommended: 'de',
  target: 'settings.language',
};
const Q_MULTI: RoundQuestion = {
  id: 'regions',
  question: 'Which regions?',
  kind: 'multi',
  options: ['EU', 'US'],
  recommended: 'EU',
  target: 'context',
};
const Q_TEXT: RoundQuestion = {
  id: 'rules',
  question: 'What should be dropped?',
  kind: 'text',
  recommended: 'ads\nmemes',
  target: 'brief.filterRules',
};

const openRound = (props: Partial<Parameters<typeof OpenRound>[0]> = {}) =>
  renderToStaticMarkup(
    <OpenRound
      round={1}
      questions={[Q_LANG, Q_MULTI, Q_TEXT]}
      drafts={{}}
      note=""
      busy={false}
      onDraft={noop}
      onNote={noop}
      onNext={noop}
      onGoodEnough={noop}
      {...props}
    />,
  );

describe('lookup panel', () => {
  it('says behind each channel read when it last posted, and marks a silent one and one without posts', () => {
    const at = (year: number, month: number, day: number) => new Date(year, month - 1, day, 12).getTime() / 1000;
    const channel = (tgId: string, lastPost: number | 'none' | null, silent: boolean) =>
      ({ ...LOOKUP.channels[0]!, tgId, title: `Channel ${tgId}`, lastPost, silent });
    vi.useFakeTimers({ now: new Date(2026, 11, 28, 12) });
    const html = renderToStaticMarkup(
      <LookupPanel lookup={{ ...LOOKUP, channels: [channel('a', at(2026, 12, 25), false), channel('s', at(2026, 12, 3), true), channel('u', null, false), channel('n', 'none', true)] }} spendUsd={0} />,
    );
    vi.useRealTimers();
    const rows = html.match(/<li.*?<\/li>/g)!.filter((r) => r.includes('Channel '));
    expect(rows.map((r) => r.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim())).toEqual([
      'Channel a @fintechde 12,000 subs last post 3 days ago',
      'Channel s @fintechde 12,000 subs silent since 3 December',
      'Channel u @fintechde 12,000 subs last post not known',
      'Channel n @fintechde 12,000 subs no posts',
    ]);
    // Only the silent one and the one without posts are marked.
    expect(rows.map((r) => r.includes('rounded-full'))).toEqual([false, true, false, true]);
  });
  it('shows sources, channels read, search count, cost and the running planner spend', () => {
    const html = renderToStaticMarkup(<LookupPanel lookup={LOOKUP} spendUsd={0.0456} />);
    expect(html).toContain('What I looked up');
    expect(html).toContain('Fintech overview');
    expect(html).toContain('href="https://example.com/b"');
    expect(html).toContain('Fintech DE');
    expect(html).toContain('@fintechde');
    expect(html).toContain('Payments Daily');
    expect(html).toContain('3 searches');
    expect(html).toContain('$0.01');
    expect(html).toContain('Planner spend');
    expect(html).toContain('$0.05');
  });
  it('shows the tokens of a lookup and of the spend on the Claude subscription, and no price of nothing', () => {
    const html = renderToStaticMarkup(<LookupPanel lookup={{ ...LOOKUP, costUsd: 0, subscriptionTokens: 19_866 }} spendUsd={0} spendTokens={21_000} />);
    expect(html).toContain('lookup cost 19,866 tokens on your Claude subscription');
    expect(html).toContain('Planner spend 21,000 tokens on your Claude subscription');
  });
  it('links a source that has no excerpt, by its address where it has no title either', () => {
    const sources = [{ url: 'https://example.com/untitled', title: '', content: '' }];
    const html = renderToStaticMarkup(<LookupPanel lookup={{ ...LOOKUP, sources }} spendUsd={0} />);
    expect(html).toMatch(/href="https:\/\/example\.com\/untitled"[^>]*>https:\/\/example\.com\/untitled</);
  });
  it('says when Telegram is not connected', () => {
    const html = renderToStaticMarkup(
      <LookupPanel
        lookup={{ ...LOOKUP, channels: [], warnings: ['Telegram is not connected, so no channels were looked up.'] }}
        spendUsd={0}
      />,
    );
    expect(html).toContain('Telegram is not connected');
  });
});

describe('an open round', () => {
  it('prefills every recommended answer and offers an own answer and Doesn\'t matter on every kind', () => {
    const html = openRound();
    expect(html).toMatch(/aria-pressed="true"[^>]*>German</); // language chip shows the table name
    expect(html).toContain('>English<');
    expect(html).toContain('>Ukrainian<');
    expect(html).toMatch(/aria-pressed="true"[^>]*>EU</);
    expect(html).toMatch(/<textarea[^>]*>ads\nmemes<\/textarea>/);
    expect(html.match(/Doesn’t matter/g)).toHaveLength(3);
    // an own-answer field on the choice and the multi question (the text question's box is its own field)
    expect(html.match(/aria-label="Your own answer"/g)).toHaveLength(2);
  });
  it('ends with the round note box and shows Good enough from round 1', () => {
    const html = openRound({ note: 'also no polls' });
    expect(html).toContain('Anything else?');
    expect(html).toMatch(/<textarea[^>]*aria-label="Anything else\?"[^>]*>also no polls<\/textarea>/);
    expect(html).toContain('Good enough, build the brief');
    expect(html).toContain('Next round');
  });
  it('shows an own answer in place of the chip and marks Doesn\'t matter as pressed', () => {
    const own = setOwnAnswer(initialDraft(Q_LANG), 'Swiss German');
    const html = openRound({ drafts: { language: own, regions: doesntMatter(initialDraft(Q_MULTI)) } });
    expect(html).toContain('value="Swiss German"');
    expect(html).not.toMatch(/aria-pressed="true"[^>]*>German</);
    expect(html).toMatch(/aria-pressed="true"[^>]*>Doesn’t matter</);
  });
  it('shows every question of a round, however many', () => {
    const html = openRound({ questions: [Q_LANG, Q_MULTI, Q_TEXT] });
    for (const q of [Q_LANG, Q_MULTI, Q_TEXT]) expect(html).toContain(q.question);
  });
});

describe('a failed round', () => {
  it('offers Retry and keeps Good enough', () => {
    const html = renderToStaticMarkup(<RoundFailure message="The planner returned bad JSON." busy={false} onRetry={noop} onGoodEnough={noop} />);
    expect(html).toContain('The planner returned bad JSON.');
    expect(html).toContain('Retry');
    expect(html).toContain('Good enough, build the brief');
  });
});

describe('answered rounds', () => {
  it('collapse, keeping their answers and note readable', () => {
    const rec = recordRound([Q_LANG, Q_TEXT], { language: setOwnAnswer(initialDraft(Q_LANG), 'Swiss German') }, 'no polls', 1);
    const html = renderToStaticMarkup(<AnsweredRounds rounds={[rec]} />);
    expect(html).toMatch(/<details(?![^>]*\sopen)/);
    expect(html).toContain('Round 1');
    expect(html).toContain('Swiss German');
    expect(html).toContain('no polls');
  });
  it('shows a language answer by its table name', () => {
    const rec = recordRound([Q_LANG], {}, '', 1);
    expect(renderToStaticMarkup(<AnsweredRounds rounds={[rec]} />)).toContain('German');
  });
});

describe('the describe step', () => {
  it('offers "Skip, I\'ll write the brief myself" next to the interview', () => {
    const html = renderToStaticMarkup(
      <DescribeStep
        name="Fintech"
        description="German channels about payments."
        busy={false}
        error={null}
        onName={noop}
        onDescription={noop}
        onStart={noop}
        onSkip={noop}
      />,
    );
    expect(html).toContain('Generate the interview');
    expect(html).toContain('Skip, I&#x27;ll write the brief myself');
  });
});

describe('a skipped interview', () => {
  it('opens the editable summary prefilled from the description, with no planner round to correct', () => {
    const description = 'German channels about payments and fintech regulation.';
    const html = renderToStaticMarkup(
      <InterviewSummaryEditor
        summary={skippedSummary(description)}
        builtWithoutPlanner={false}
        correctionUsed={false}
        busy={false}
        onChange={noop}
        onConfirm={noop}
      />,
    );
    // The description is the topic statement: scoped to that field, not to any textarea.
    expect(html).toMatch(new RegExp(`<textarea[^>]*aria-label="Topic statement"[^>]*>${description}</textarea>`));
    expect(html).toContain('Add coverage topic');
    expect(html).not.toContain('aria-label="coverage topic 1"');
    expect(html).not.toContain('aria-label="section 1"');
    expect(html).not.toContain('aria-label="Not quite"');
  });
});

describe('answered rounds and a used correction', () => {
  it('does not show the correction marker as a round', () => {
    const rec = recordRound([Q_LANG], {}, '', 1);
    const html = renderToStaticMarkup(<AnsweredRounds rounds={[rec, recordCorrection('more')]} />);
    expect(html).toContain('Round 1');
    expect(html).not.toContain('Round 2');
  });
});

describe('the busy label of a round call', () => {
  it('says the summary is being built for Good enough, and the next round for Next round', () => {
    const good = renderToStaticMarkup(<RoundBusy action="good_enough" />);
    expect(good).toContain('building the brief summary');
    expect(good).not.toContain('next round');
    expect(renderToStaticMarkup(<RoundBusy action="next" />)).toContain('writing the next round');
  });
});
