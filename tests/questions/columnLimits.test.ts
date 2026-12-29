import { describe, expect, it } from 'vitest';
import { parseQuestion } from '../../src/server/questions/request.js';
import { DEFAULT_INSTRUCTIONS, groupUser, systemPrompt } from '../../src/server/reconciler/prompt.js';
import { MAX_COLUMN_NAME, MAX_COLUMN_VALUES, MAX_COLUMNS, MAX_QUESTION_LENGTH, MAX_VALUE_LENGTH, type Column } from '../../src/shared/questions.js';

/** A column’s description has room for a rule that was tried on real posts (#131). */

const question = (description: string) => ({ question: 'Q', columns: [{ name: 'A', description, type: 'text', values: [] }] });

describe('a column’s description', () => {
  it('has at most 700 characters', () => {
    expect(parseQuestion(question('d'.repeat(700)))).toMatchObject({ ok: true });
    expect(parseQuestion(question('d'.repeat(701)))).toEqual({ ok: false, error: 'A description has at most 700 characters.' });
  });

  it('leaves room for findings in a request of the reconciler, also with the largest columns there can be', () => {
    const long = (length: number, i: number) => `${i} `.padEnd(length, 'x');
    const columns: Column[] = Array.from({ length: MAX_COLUMNS }, (_, c) => ({
      name: long(MAX_COLUMN_NAME, c),
      description: long(700, c),
      type: 'list',
      values: Array.from({ length: MAX_COLUMN_VALUES }, (_, v) => long(MAX_VALUE_LENGTH, v)),
    }));
    const asking = { question: 'q'.repeat(MAX_QUESTION_LENGTH), language: 'English', columns };
    const empty = systemPrompt('group', DEFAULT_INSTRUCTIONS).length + groupUser(asking, []).length;
    // 60,000 is what a request holds unless llm.writerMaxInputChars says otherwise.
    expect(empty).toBeLessThan(60_000 - 5_000);
  });
});
