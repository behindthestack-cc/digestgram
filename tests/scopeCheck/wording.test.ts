import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { MAX_POST_QUESTION } from '../../src/shared/scopeCheck.js';
import { buildCheckRequest, makePostQuestion, SCOPE_WORDING } from '../../src/server/scopeCheck/question.js';

/**
 * What a scope check asks Jev (#145). The wording of the request is part of when two questions are
 * the same: a change of it needs a new number.
 */

const request = buildCheckRequest([{ key: '1', channel: 'Alpha', text: 'A post.' }], 'Would this post help to answer the question “x”?', { maxCharsPerPost: 900 });

describe('the request of a scope check', () => {
  it('has the wording that its number was given to', () => {
    const { posts: _, ...state } = request.state;
    const sum = createHash('sha256').update(JSON.stringify([state, request.questions])).digest('hex');
    expect([SCOPE_WORDING, sum]).toEqual([1, '36c27d3ad2cef9aad2c7aa839ef57c52be27aa433d18f371f9f3edf3fb9a740f']);
  });

  it('asks one yes-or-no question for each post, without signal or kind', () => {
    expect(Object.keys(request.questions)).toEqual(['help_p0']);
  });
});

describe('the question for the posts', () => {
  it('holds the question, what the columns ask for and their values, but not their names', () => {
    const made = makePostQuestion(' Who speaks? ', [
      { name: 'Speaker', description: 'Who says it', type: 'text', values: [] },
      { name: 'Side', description: '', type: 'list', values: ['for', 'against', 'unclear'] },
      { name: 'Empty', description: '', type: 'text', values: [] },
    ]);
    expect(made).toBe('Would this post help to answer the question “Who speaks?”? The answer should also note: Who says it; one of: for, against.');
  });

  it('stays short enough to be asked, whatever the columns hold', () => {
    const columns = Array.from({ length: 12 }, (_, i) => ({
      name: `Column ${i}`, description: 'چه کسی '.repeat(100), type: 'list' as const, values: Array.from({ length: 30 }, (_, k) => `${k} ${'v'.repeat(90)}`),
    }));
    const made = makePostQuestion('q'.repeat(2000), columns);
    expect(made.length).toBeLessThanOrEqual(MAX_POST_QUESTION);
    expect(made).toContain('q'.repeat(2000));
  });
});
