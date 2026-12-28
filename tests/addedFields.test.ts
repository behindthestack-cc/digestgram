import { describe, expect, it } from 'vitest';
import { recordedAlready, takingOut, type AddedField, type Refused } from './helpers/addedFields.js';

/** The list of added fields, held against small made-up answers: it must not let anything through. */

const flag: AddedField = { answers: '/api/runs/:id/posts', at: 'posts[].flag', why: 'made up' };
const today = () => ({ posts: [{ id: 1, flag: true, text: 'a' }, { id: 2, flag: false, text: 'b' }] });
const recorded = { posts: [{ id: 1, text: 'a' }, { id: 2, text: 'b' }] };

describe('the added fields', () => {
  it('are taken out of the answers they name, and everything else keeps its order', () => {
    const list = takingOut([flag]);
    const body = today();
    expect(JSON.stringify(list.takeOut('GET /api/runs/run_1/posts?limit=2', body))).toBe(JSON.stringify(recorded));
    expect(body).toEqual(today());
    expect(list.takeOut('GET /api/runs/run_1', today())).toEqual(today());
    expect(list.unmatched()).toEqual([]);
  });

  it('are found in a list that is the whole answer, and past ids that stand for items', () => {
    const list = takingOut([{ ...flag, answers: '/api/runs/:id/events', at: '[].flag' }]);
    expect(list.takeOut('GET /api/runs/run_1/events', [7, { id: 8, flag: 1 }])).toEqual([7, { id: 8 }]);
  });

  it('with an entry that matches nothing anywhere are reported', () => {
    const nowhere = { ...flag, at: 'posts[].missing' };
    const elsewhere = { ...flag, answers: '/api/digests' };
    const list = takingOut([flag, nowhere, elsewhere]);
    list.takeOut('GET /api/runs/run_1/posts', today());
    expect(list.unmatched()).toEqual([nowhere, elsewhere]);
  });

  it('leave a field that is not listed, so that the comparison fails', () => {
    const body = { posts: [{ id: 1, flag: true, unlisted: 1, text: 'a' }] };
    expect(takingOut([flag]).takeOut('GET /api/runs/run_1/posts', body)).toEqual({ posts: [{ id: 1, unlisted: 1, text: 'a' }] });
  });

  it('write the old answer for a refused request only where the app refuses it, and report one never used', () => {
    const zero: Refused = {
      asked: 'limit=0',
      today: { status: 400, error: 'No.' },
      then: () => ({ status: 200, body: { posts: [] } }),
      why: 'made up',
    };
    const unused: Refused = { ...zero, asked: 'limit=abc' };
    const list = takingOut([], [zero, unused]);
    const refused = { status: 400, type: 'json', body: { error: 'No.' } };
    expect(list.asBefore('limit=0', refused, [])).toEqual({ status: 200, type: 'json', body: { posts: [] } });
    expect(list.asBefore('limit=2', refused, [])).toBe(refused);
    for (const other of [{ status: 200, body: { posts: [] } }, { status: 400, body: { error: 'Other.' } }]) {
      expect(() => list.asBefore('limit=0', other, [])).toThrow('limit=0 is listed');
    }
    expect(list.unmatched()).toEqual([unused]);
  });

  it('with an entry for a field the recording already has are reported', () => {
    const answers = {
      'GET /api/runs/run_1/posts': recorded,
      'GET /api/runs/run_1': { posts: [{ flag: 1 }] },
      'GET /api/runs/run_1/posts?limit=9': undefined, // recorded as the same as another answer
    };
    const text = { ...flag, at: 'posts[].text' };
    expect(recordedAlready([flag, text], Object.entries(answers))).toEqual([text]);
  });
});
