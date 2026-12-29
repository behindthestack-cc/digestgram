import { describe, expect, it } from 'vitest';
import { columnProblems } from '../../src/shared/columnCheck.js';
import { parseQuestion } from '../../src/server/questions/request.js';
import type { Column } from '../../src/shared/questions.js';

/** The one check of columns, which the server and the form share (#107). */

const col = (patch: Partial<Column> = {}): Column => ({ name: 'Side', description: '', type: 'text', values: [], ...patch });

describe('what is wrong with each column', () => {
  it('says nothing about good columns', () => {
    expect(columnProblems([col(), col({ name: 'Kind', type: 'list', values: ['a'] })])).toEqual([null, null]);
  });

  it('says it at the column where it is wrong', () => {
    expect(
      columnProblems([col({ name: '  ' }), col(), col({ name: 'side' }), col({ name: 'K', type: 'list', values: ['unclear'] })]),
    ).toEqual(['A column’s name is empty.', null, 'Two columns have the same name.', 'The list of “K” needs at least one value.']);
  });

  it('finds names that look the same on the page', () => {
    expect(columnProblems([col({ name: 'Who says it' }), col({ name: ' who  says it' })])[1]).toBe('Two columns have the same name.');
  });

  it('takes a list of the most values there are', () => {
    const columns = [col({ type: 'list', values: Array.from({ length: 30 }, (_, i) => `v${i}`) })];
    expect(columnProblems(columns)).toEqual([null]);
    expect(parseQuestion({ question: 'Q?', columns }).ok).toBe(true);
  });

  it('is the server’s own wording', () => {
    for (const columns of [
      [col({ name: '' })],
      [col({ name: 'x'.repeat(61) })],
      [col({ description: 'x'.repeat(701) })],
      [col({ type: 'list', values: ['x'.repeat(101)] })],
      [col({ type: 'list', values: Array.from({ length: 31 }, (_, i) => `v${i}`) })],
      [col(), col()],
    ]) {
      const parsed = parseQuestion({ question: 'Q?', columns });
      expect(parsed.ok).toBe(false);
      expect(columnProblems(columns).find(Boolean)).toBe(parsed.ok ? null : parsed.error);
    }
  });
});
