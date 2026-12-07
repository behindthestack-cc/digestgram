import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AnsweredRounds, InterviewSummaryView, LookupPanel, OpenRound, RoundFailure } from '../src/client/Interview.js';
import { initialDraft, setOwnAnswer, doesntMatter, recordRound } from '../src/shared/interviewAnswers.js';
import type { InterviewSummary, LookupResult, RoundQuestion } from '../src/shared/planner.js';

const noop = () => {};

const LOOKUP: LookupResult = {
  keywords: ['fintech'],
  factSheet: 'Fintech facts.',
  sources: [
    { url: 'https://example.com/a', title: 'Fintech overview', content: '' },
    { url: 'https://example.com/b', title: 'Payments law', content: '' },
  ],
  channels: [
    { tgId: '1', username: 'fintechde', title: 'Fintech DE', participants: 12000, verified: false, excerpts: ['x'] },
    { tgId: '2', username: null, title: 'Payments Daily', participants: null, verified: false, excerpts: [] },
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
    const own = setOwnAnswer(Q_LANG, initialDraft(Q_LANG), 'Swiss German');
    const html = openRound({ drafts: { language: own, regions: doesntMatter(initialDraft(Q_MULTI)) } });
    expect(html).toContain('value="Swiss German"');
    expect(html).not.toMatch(/aria-pressed="true"[^>]*>German</);
    expect(html).toMatch(/aria-pressed="true"[^>]*>Doesn’t matter</);
  });
  it('shows every question of a round, however many', () => {
    expect(openRound({ questions: [Q_LANG, Q_MULTI, Q_TEXT] }).match(/Which|What should/g)?.length).toBeGreaterThanOrEqual(3);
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
    const rec = recordRound([Q_LANG, Q_TEXT], { language: setOwnAnswer(Q_LANG, initialDraft(Q_LANG), 'Swiss German') }, 'no polls', 1);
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

describe('the interview summary', () => {
  const SUMMARY: InterviewSummary = {
    language: 'de',
    topicStatement: 'Fintech-Nachrichten aus dem DACH-Raum.',
    coverage: ['A', 'B', 'C', 'D', 'E', 'F', 'G'],
    sections: ['Zahlungen', 'Regulierung', 'Finanzierung'],
    filterRules: ['Drop posts that advertise courses'],
    sourceNote: 'Meist Branchenkanäle.',
    keywords: ['fintech', 'zahlungen'],
  };
  const render = (builtWithoutPlanner: boolean) =>
    renderToStaticMarkup(<InterviewSummaryView summary={SUMMARY} builtWithoutPlanner={builtWithoutPlanner} />);
  it('shows every field read-only, all coverage topics included', () => {
    const html = render(false);
    expect(html).toContain('Fintech-Nachrichten aus dem DACH-Raum.');
    for (const t of ['A', 'B', 'C', 'D', 'E', 'F', 'G']) expect(html).toContain(`>${t}<`);
    expect(html).toContain('Regulierung');
    expect(html).toContain('Drop posts that advertise courses');
    expect(html).toContain('Meist Branchenkanäle.');
    expect(html).toContain('German');
    expect(html).toContain('zahlungen');
    expect(html).not.toContain('<textarea');
    expect(html).not.toContain('<input');
    expect(html).not.toContain('Built without the planner');
  });
  it('flags a summary built without the planner', () => {
    expect(render(true)).toContain('Built without the planner');
  });
});
