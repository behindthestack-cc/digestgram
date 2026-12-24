import { describe, expect, it } from 'vitest';
import { checkQuestions, MAX_OPTIONS, MAX_QUESTIONS, sameQuestion, valuesOf, type QuestionDraft } from '../src/shared/commentQuestions.js';

/** The limits of the user's own questions about comments (#122). */

const yesno = (words: string): QuestionDraft => ({ kind: 'yesno', words, options: [] });
const choice = (words: string, options: string[]): QuestionDraft => ({ kind: 'choice', words, options });
const ok = (drafts: QuestionDraft[]) => checkQuestions(drafts) as { questions: QuestionDraft[] };
const error = (drafts: QuestionDraft[]) => (checkQuestions(drafts) as { error: string }).error;

describe('the questions of a set', () => {
  it('keeps the words as typed, without the spaces around them, and drops options from a yes/no one', () => {
    expect(ok([{ kind: 'yesno', words: '  calls for violence \n', options: ['x'] }]).questions).toEqual([yesno('calls for violence')]);
  });

  it('counts options that are the same after trimming and case as one, and leaves out empty ones and “None of these”', () => {
    expect(ok([choice('Who is blamed?', [' The city ', 'the CITY', '', 'none of these', 'The port'])]).questions[0]!.options).toEqual(['The city', 'The port']);
  });

  it('counts options that look the same as one: white space, invisible marks and the form of a letter don’t tell them apart', () => {
    const options = ['Café  du port', 'Cafe\u0301 du\u00a0port', '\u200fcafé du port\u200e', 'The port'];
    expect(ok([choice('Who?', options)]).questions[0]!.options).toEqual(['Café  du port', 'The port']);
    expect(sameQuestion(yesno('Loud  words?'), yesno('\u200eloud words?'))).toBe(true);
    // An accent and the joiner of Persian make another word.
    expect(ok([choice('Who?', ['ano', 'año', 'می\u200cخورد', 'میخورد'])]).questions[0]!.options).toHaveLength(4);
  });

  it('keeps an option in one line, as the form shows one in each', () => {
    expect(ok([choice('Who\nis it?', ['the\ncity', 'the port'])]).questions).toEqual([choice('Who is it?', ['the city', 'the port'])]);
  });

  it('takes words of invisible marks alone for none', () => {
    expect(error([yesno('\u200f \u200b')])).toMatch(/Question 1 has no words/);
    expect(error([choice('Who?', ['a', '\u200e'])])).toMatch(/at least 2 different options/);
  });

  it('says what to do about each limit', () => {
    expect(error([yesno('  ')])).toMatch(/Question 1 has no words\. Write/);
    expect(error([yesno('a'), yesno('x'.repeat(301))])).toMatch(/Question 2 is longer than 300 characters\. Shorten/);
    expect(error([choice('Who?', ['only', 'ONLY'])])).toMatch(/at least 2 different options\. Add/);
    expect(error([choice('Who?', Array.from({ length: MAX_OPTIONS + 1 }, (_, i) => `o${i}`))])).toMatch(/at most 12 options\. Leave/);
    expect(error([choice('Who?', ['a', 'x'.repeat(101)])])).toMatch(/option of question 1 is longer than 100 characters\. Shorten/);
    expect(error(Array.from({ length: MAX_QUESTIONS + 1 }, (_, i) => yesno(`q${i}`)))).toMatch(/at most 10 questions\. Remove/);
  });

  it('takes “None of these” as no part of the 12', () => {
    const options = [...Array.from({ length: 12 }, (_, i) => `o${i}`), 'None of these'];
    expect(ok([choice('Who?', options)]).questions[0]!.options).toHaveLength(12);
    expect(valuesOf(choice('Who?', ['a', 'b']))).toEqual([
      { key: 'o0', words: 'a' },
      { key: 'o1', words: 'b' },
      { key: 'none', words: 'None of these' },
    ]);
    expect(valuesOf(yesno('Loud?'))).toEqual([
      { key: 'yes', words: 'yes' },
      { key: 'no', words: 'no' },
    ]);
  });

  it('knows a question that is there: same kind, words and options', () => {
    expect(sameQuestion(choice('Who?', ['a', 'b']), choice(' who? ', ['B', 'a']))).toBe(true);
    expect(sameQuestion(choice('Who?', ['a', 'b']), choice('Who?', ['a', 'c']))).toBe(false);
    expect(sameQuestion(yesno('Who?'), choice('Who?', ['a', 'b']))).toBe(false);
    expect(ok([yesno('Loud?'), yesno('loud?'), yesno('Kind?')]).questions.map((q) => q.words)).toEqual(['Loud?', 'Kind?']);
  });
});
