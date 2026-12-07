import { describe, expect, it } from 'vitest';
import {
  chooseOption,
  correctionUsed,
  recordCorrection,
  seedCoverage,
  wizardBrief,
  correctionRequest,
  toggleDoesntMatter,
  doesntMatter,
  goodEnoughRound,
  initialDraft,
  recordAnswer,
  recordRound,
  setOwnAnswer,
  skippedSummary,
} from '../src/shared/interviewAnswers.js';
import type { RoundQuestion } from '../src/shared/planner.js';

const single: RoundQuestion = {
  id: 'tone',
  question: 'Which tone?',
  kind: 'choice',
  options: ['dry', 'lively', 'formal'],
  recommended: 'dry',
  target: 'context',
};
const multi: RoundQuestion = {
  id: 'regions',
  question: 'Which regions?',
  kind: 'multi',
  options: ['EU', 'US', 'Asia'],
  recommended: 'EU; US',
  target: 'context',
};
const text: RoundQuestion = {
  id: 'rules',
  question: 'What to drop?',
  kind: 'text',
  recommended: 'ads\nmemes',
  target: 'brief.filterRules',
};

describe('interview answer recording', () => {
  it('records an untouched question as recommended', () => {
    for (const q of [single, multi, text]) {
      const a = recordAnswer(q, initialDraft(q), 2);
      expect(a).toMatchObject({ questionId: q.id, question: q.question, answer: q.recommended, how: 'recommended', target: q.target, round: 2 });
    }
  });

  it('prefills the recommendation: a chip for choice, chips for multi, the text box for text', () => {
    expect(initialDraft(single)).toMatchObject({ chips: ['dry'], own: '' });
    expect(initialDraft(multi).chips).toEqual(['EU', 'US']);
    expect(initialDraft(text).own).toBe('ads\nmemes');
  });

  it('an own answer on a single-choice question replaces the chip', () => {
    const d = setOwnAnswer(single, initialDraft(single), 'wry and short');
    expect(recordAnswer(single, d, 1)).toMatchObject({ answer: 'wry and short', how: 'own' });
  });

  it('picking another chip on a single-choice question replaces the first and drops an own answer', () => {
    const own = setOwnAnswer(single, initialDraft(single), 'wry');
    const d = chooseOption(single, own, 'formal');
    expect(d.chips).toEqual(['formal']);
    expect(recordAnswer(single, d, 1)).toMatchObject({ answer: 'formal', how: 'own' });
  });

  it('an own answer on a multi-choice question adds to the chips', () => {
    const d = setOwnAnswer(multi, initialDraft(multi), 'Latin America');
    expect(recordAnswer(multi, d, 1)).toMatchObject({ answer: 'EU; US; Latin America', how: 'own' });
  });

  it('toggles chips on a multi-choice question', () => {
    const d = chooseOption(multi, chooseOption(multi, initialDraft(multi), 'US'), 'Asia');
    expect(d.chips).toEqual(['EU', 'Asia']);
  });

  it('a prefilled text box counts as an own answer once edited', () => {
    const d = setOwnAnswer(text, initialDraft(text), 'ads\nmemes\njobs');
    expect(recordAnswer(text, d, 1)).toMatchObject({ answer: 'ads\nmemes\njobs', how: 'own' });
  });

  it('a text box edited back to the recommendation is recommended again', () => {
    const d = setOwnAnswer(text, setOwnAnswer(text, initialDraft(text), 'x'), 'ads\nmemes');
    expect(recordAnswer(text, d, 1).how).toBe('recommended');
  });

  it("Doesn't matter takes the recommendation and is recorded as doesnt_matter", () => {
    const edited = setOwnAnswer(single, initialDraft(single), 'wry');
    const a = recordAnswer(single, doesntMatter(edited), 1);
    expect(a).toMatchObject({ answer: 'dry', how: 'doesnt_matter' });
  });

  it('editing after Doesn\'t matter makes it an own answer again', () => {
    const d = setOwnAnswer(single, doesntMatter(initialDraft(single)), 'wry');
    expect(recordAnswer(single, d, 1)).toMatchObject({ answer: 'wry', how: 'own' });
  });

  it('records a round with its note', () => {
    const r = recordRound([single, text], { tone: setOwnAnswer(single, initialDraft(single), 'wry') }, '  also no polls ', 3);
    expect(r.note).toBe('also no polls');
    expect(r.questions).toEqual([single, text]);
    expect(r.answers.map((a) => [a.questionId, a.how, a.round])).toEqual([
      ['tone', 'own', 3],
      ['rules', 'recommended', 3],
    ]);
  });

  it('Good enough takes the open round\'s recommendations', () => {
    const r = goodEnoughRound([single, multi, text], 2);
    expect(r.answers.map((a) => [a.answer, a.how])).toEqual([
      ['dry', 'recommended'],
      ['EU; US', 'recommended'],
      ['ads\nmemes', 'recommended'],
    ]);
    expect(r.note).toBe('');
  });

  it('Good enough keeps the edits and the note of the open round', () => {
    const drafts = { tone: chooseOption(single, initialDraft(single), 'lively'), rules: setOwnAnswer(text, initialDraft(text), 'only ads') };
    const r = goodEnoughRound([single, multi, text], 2, drafts, ' watch the ECB ');
    expect(r.answers.map((a) => [a.answer, a.how])).toEqual([
      ['lively', 'own'],
      ['EU; US', 'recommended'],
      ['only ads', 'own'],
    ]);
    expect(r.note).toBe('watch the ECB');
  });

  it('a skipped interview is a summary of the description as topic statement and nothing else', () => {
    const s = skippedSummary('Deutsche Kanäle über Zahlungen, Fintech und Bankenregulierung in der Schweiz.');
    expect(s).toEqual({
      language: 'de',
      topicStatement: 'Deutsche Kanäle über Zahlungen, Fintech und Bankenregulierung in der Schweiz.',
      coverage: [],
      sections: [],
      filterRules: [],
      sourceNote: '',
      keywords: [],
    });
  });

  it("takes \"Doesn't matter\" back, keeping the draft as it was", () => {
    const d = setOwnAnswer(text, initialDraft(text), 'only ads');
    const on = toggleDoesntMatter(d);
    expect(on.doesntMatter).toBe(true);
    const off = toggleDoesntMatter(on);
    expect(off).toEqual({ ...d, doesntMatter: false });
    expect(recordAnswer(text, off, 1).how).toBe('own');
  });

  it('a correction request carries the summary as the user edited it', () => {
    const edited = skippedSummary('Deutsche Kanäle über Zahlungen und Fintech im DACH-Raum.');
    const lookup = { keywords: [], factSheet: '', sources: [], channels: [], searchCount: 0, costUsd: 0, warnings: [], model: null };
    const req = correctionRequest('desc', lookup, [], edited, 'more about banks');
    expect(req).toEqual({ description: 'desc', lookup, rounds: [], action: 'correct', correction: 'more about banks', summary: edited });
  });

  it('builds the create brief from the summary, the answers and the round notes, dropping blanks', () => {
    const summary = { ...skippedSummary('Deutsche Kanäle über Zahlungen und Fintech.'), coverage: ['Zahlungen', ' '], sections: ['A', 'B', 'C'], filterRules: ['Drop posts that sell courses', ''], keywords: ['fintech', ''], sourceNote: 'Note.' };
    const r1 = recordRound([single, text], {}, ' focus on CH ', 1);
    const r2 = recordRound([multi], {}, '', 2);
    expect(wizardBrief(summary, 'my description', [r1, r2, recordCorrection('x')])).toEqual({
      description: 'my description',
      answers: [...r1.answers, ...r2.answers],
      keywords: ['fintech'],
      topicStatement: summary.topicStatement,
      coverage: ['Zahlungen'],
      sections: ['A', 'B', 'C'],
      filterRules: ['Drop posts that sell courses'],
      sourceNote: 'Note.',
      roundNotes: ['focus on CH'],
    });
  });

  it('records the used correction in the rounds, so a second one is known to be used', () => {
    const r1 = recordRound([single], {}, '', 1);
    expect(correctionUsed([r1])).toBe(false);
    const rounds = [r1, recordCorrection('more banks')];
    expect(rounds[1]).toEqual({ questions: [], answers: [], note: '', correction: 'more banks' });
    expect(correctionUsed(rounds)).toBe(true);
  });

  it('seeds are ranked on non-blank coverage only', () => {
    expect(seedCoverage({ ...skippedSummary('x'), coverage: ['Rates', '', '  Inflation '] })).toEqual(['Rates', 'Inflation']);
  });
});
