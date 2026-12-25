// The user's own questions about comments: what they are, their limits and their values.

export type QuestionKind = 'yesno' | 'choice';

/** A question as the user writes it; `options` is empty for a yes/no one. */
export interface QuestionDraft {
  kind: QuestionKind;
  words: string;
  options: string[];
}

/** A question of a comment set, with an id that never changes. */
export interface OwnQuestion extends QuestionDraft {
  id: string;
}

export interface QuestionValue {
  /** What is stored and what a filter names; never the user's words. */
  key: string;
  words: string;
}

/** A question of a set with the values it can be answered with. */
export interface SetQuestion extends OwnQuestion {
  values: QuestionValue[];
}

export const MAX_QUESTIONS = 10;
export const MIN_OPTIONS = 2;
export const MAX_OPTIONS = 12;
export const MAX_QUESTION_WORDS = 300;
export const MAX_OPTION_WORDS = 100;
/** Always a value of a choice, added by the app and not counted among the options. */
export const NONE_WORDS = 'None of these';

/** Said where a question of the user is asked or its numbers are told. */
export const UNMEASURED = 'How well Jev answers your own questions hasn’t been measured.';

/** From which probability on the answer to a yes/no question counts as yes. */
export const YES_FROM = 0.5;

/** The answers a question can have. */
export function valuesOf(question: QuestionDraft): QuestionValue[] {
  if (question.kind === 'yesno') return [{ key: 'yes', words: 'yes' }, { key: 'no', words: 'no' }];
  return [...question.options.map((words, i) => ({ key: `o${i}`, words })), { key: 'none', words: NONE_WORDS }];
}

/** Marks that nobody sees, of writing direction above all. Not the joiners, which change words of Persian. */
export const UNSEEN = /[\u061C\u200B\u200E\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g;

/** Words that look the same come out the same, and words that show nothing come out empty. */
export const plain = (s: string) => s.replace(UNSEEN, '').normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();

/** The form shows an option on a line of its own, so a line break in one would make two of it. */
export const inOneLine = (s: string) => s.trim().replace(/\s*[\r\n\u2028\u2029]\s*/g, ' ');

/** Whether asking `b` would ask what `a` asks: the order of the options doesn't count. */
export function sameQuestion(a: QuestionDraft, b: QuestionDraft): boolean {
  const options = (q: QuestionDraft) => JSON.stringify(q.options.map(plain).sort());
  return a.kind === b.kind && plain(a.words) === plain(b.words) && options(a) === options(b);
}

/** A question as it is kept: trimmed, in one line, and without options that are empty, repeated or the app's own. */
export function tidied({ kind, words, options }: QuestionDraft): QuestionDraft {
  const seen = new Set([plain(NONE_WORDS), '']);
  const kept = (kind === 'choice' ? options : []).map(inOneLine).filter((o) => !seen.has(plain(o)) && !!seen.add(plain(o)));
  return { kind, words: inOneLine(words), options: kept };
}

/** What is wrong with a tidied question and what to do about it; null when nothing is. `which` names it. */
export function questionProblem(q: QuestionDraft, which: string): string | null {
  if (!plain(q.words)) return `${which} has no words. Write what is asked, or remove it.`;
  if (q.words.length > MAX_QUESTION_WORDS) return `${which} is longer than ${MAX_QUESTION_WORDS} characters. Shorten it.`;
  if (q.kind !== 'choice') return null;
  if (q.options.length < MIN_OPTIONS) return `${which} needs at least ${MIN_OPTIONS} different options. Add one, or make it a yes/no question.`;
  if (q.options.length > MAX_OPTIONS) return `${which} has at most ${MAX_OPTIONS} options. Leave some out, or ask a second question.`;
  if (q.options.some((o) => o.length > MAX_OPTION_WORDS)) {
    return `An option of ${which.toLowerCase()} is longer than ${MAX_OPTION_WORDS} characters. Shorten it.`;
  }
  return null;
}

/** The questions of a set as they are kept, or the first thing to change about them. */
export function checkQuestions(drafts: readonly QuestionDraft[]): { questions: QuestionDraft[] } | { error: string } {
  const questions: QuestionDraft[] = [];
  for (const [i, draft] of drafts.entries()) {
    const q = tidied(draft);
    const problem = questionProblem(q, `Question ${i + 1}`);
    if (problem) return { error: problem };
    if (!questions.some((other) => sameQuestion(other, q))) questions.push(q);
  }
  if (questions.length > MAX_QUESTIONS) return { error: `A set has at most ${MAX_QUESTIONS} questions. Remove some.` };
  return { questions };
}
