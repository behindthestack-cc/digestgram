import { briefToSave } from './brief.js';
import { detectLanguage } from './languages.js';
import type { InterviewSummary, LookupResult, RoundQuestion, RoundRecord, RoundRequest } from './planner.js';
import type { InterviewAnswer, ProjectBrief } from './types.js';

/**
 * Recording of interview answers: a pure module, so the wizard's UI only holds drafts and asks
 * this module what a draft means. A draft is what the user has done to one question so far.
 */
export interface AnswerDraft {
  /** The options chosen. A single-choice question holds at most one. */
  chips: string[];
  /** The own answer. For a text question it is the box itself, prefilled with the recommended answer. */
  own: string;
  doesntMatter: boolean;
}

const MULTI_SEPARATOR = '; ';
const splitChips = (recommended: string): string[] =>
  recommended
    .split(/;|\n/)
    .map((s) => s.trim())
    .filter(Boolean);

/** The untouched state of a question: the recommended answer prefilled. */
export function initialDraft(q: RoundQuestion): AnswerDraft {
  if (q.kind === 'text') return { chips: [], own: q.recommended, doesntMatter: false };
  return { chips: q.kind === 'multi' ? splitChips(q.recommended) : q.recommended ? [q.recommended] : [], own: '', doesntMatter: false };
}

/** A chip clicked: a single-choice question takes it instead of the chip and of any own answer; a multi-choice one toggles it. */
export function chooseOption(q: RoundQuestion, draft: AnswerDraft, option: string): AnswerDraft {
  if (q.kind === 'multi') {
    const chips = draft.chips.includes(option) ? draft.chips.filter((c) => c !== option) : [...draft.chips, option];
    return { ...draft, chips, doesntMatter: false };
  }
  return { chips: [option], own: '', doesntMatter: false };
}

/** The own-answer field (or the prefilled text box) edited. */
export function setOwnAnswer(_q: RoundQuestion, draft: AnswerDraft, own: string): AnswerDraft {
  return { ...draft, own, doesntMatter: false };
}

/** "Doesn't matter" pressed. */
export function doesntMatter(draft: AnswerDraft): AnswerDraft {
  return { ...draft, doesntMatter: true };
}

/** "Doesn't matter" pressed again takes it back; the draft is otherwise as it was. */
export function toggleDoesntMatter(draft: AnswerDraft): AnswerDraft {
  return draft.doesntMatter ? { ...draft, doesntMatter: false } : doesntMatter(draft);
}

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

/** What a draft means as an answer to its question. */
export function recordAnswer(q: RoundQuestion, draft: AnswerDraft, round: number): InterviewAnswer {
  const base = { questionId: q.id, question: q.question, round, target: q.target };
  if (draft.doesntMatter) return { ...base, answer: q.recommended, how: 'doesnt_matter' };

  const own = draft.own.trim();
  if (q.kind === 'text') {
    if (own === '' || own === q.recommended.trim()) return { ...base, answer: q.recommended, how: 'recommended' };
    return { ...base, answer: draft.own, how: 'own' };
  }
  if (q.kind === 'choice') {
    if (own !== '') return { ...base, answer: own, how: 'own' };
    const chosen = draft.chips[0] ?? q.recommended;
    return { ...base, answer: chosen, how: chosen === q.recommended ? 'recommended' : 'own' };
  }
  // multi: an own answer adds to the chips
  const untouched = own === '' && sameSet(draft.chips, splitChips(q.recommended));
  if (untouched) return { ...base, answer: q.recommended, how: 'recommended' };
  return { ...base, answer: [...draft.chips, ...(own ? [own] : [])].join(MULTI_SEPARATOR), how: 'own' };
}

/** A round as the endpoint takes it: every question recorded from its draft (untouched ones as recommended), plus the round note. */
export function recordRound(
  questions: RoundQuestion[],
  drafts: Record<string, AnswerDraft | undefined>,
  note: string,
  round: number,
): RoundRecord {
  return {
    questions,
    answers: questions.map((q) => recordAnswer(q, drafts[q.id] ?? initialDraft(q), round)),
    note: note.trim(),
  };
}

/**
 * "Good enough, build the brief": the open round is recorded as it stands. Questions the user
 * has not touched take their recommendations; edits and the round note are kept (after a failed
 * round the open round still holds them).
 */
export function goodEnoughRound(
  questions: RoundQuestion[],
  round: number,
  drafts: Record<string, AnswerDraft | undefined> = {},
  note = '',
): RoundRecord {
  return recordRound(questions, drafts, note, round);
}

/** "Skip, I'll write the brief myself": no planner calls; the description is the topic statement, everything else is empty. */
export function skippedSummary(description: string): InterviewSummary {
  const topicStatement = description.trim();
  return {
    language: detectLanguage(topicStatement),
    topicStatement,
    coverage: [],
    sections: [],
    filterRules: [],
    sourceNote: '',
    keywords: [],
  };
}

/** The "Not quite" request: the correction starts from the summary as the user has edited it. */
export function correctionRequest(
  description: string,
  lookup: LookupResult,
  rounds: RoundRecord[],
  summary: InterviewSummary,
  correction: string,
): RoundRequest {
  return { description, lookup, rounds, action: 'correct', correction, summary };
}

/** The summary as a brief, without the description and the answers: what the brief check, the sample and the create body start from. */
export function summaryBrief(s: InterviewSummary): ProjectBrief {
  return {
    description: '',
    answers: [],
    keywords: s.keywords,
    topicStatement: s.topicStatement,
    coverage: s.coverage,
    sections: s.sections,
    filterRules: s.filterRules,
    sourceNote: s.sourceNote,
  };
}

/** The create body's brief: the edited summary with the description, every answer and the round notes, blanks dropped. */
export function wizardBrief(summary: InterviewSummary, description: string, rounds: RoundRecord[]): ProjectBrief {
  return briefToSave({
    ...summaryBrief(summary),
    description,
    answers: rounds.flatMap((r) => r.answers),
    roundNotes: rounds.map((r) => r.note.trim()).filter(Boolean),
  });
}

/** The ranked coverage the seed ranking gets: no blank rows. */
export function seedCoverage(summary: InterviewSummary): string[] {
  return summary.coverage.map((t) => t.trim()).filter(Boolean);
}

/** The mark that the one correction round was used (the endpoint is stateless and refuses a second one). */
export function recordCorrection(correction: string): RoundRecord {
  return { questions: [], answers: [], note: '', correction };
}

export const correctionUsed = (rounds: RoundRecord[]): boolean => rounds.some((r) => r.correction !== undefined);
