import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { SUPPLIED } from '../src/server/questions/supplied.js';
import { parseQuestion } from '../src/server/questions/request.js';

/**
 * The questions the app brings along (#111). Their wording has a number of its own: a result names
 * it, and a saved copy says when the original was improved. This notices a wording that changed
 * without its number.
 */

const WORDINGS: Record<string, { wording: number; checksum: string }> = {
  positions: { wording: 1, checksum: '5e086a4d4065b9cfbc56157a1bd816d2cbc92964cf154818f2e00a8fc50d714b' },
  timeline: { wording: 1, checksum: 'fa93839759b3dfdc333ab422bb94348ca26c59311560eb2582998d17447d0f81' },
};

describe('the supplied prompts', () => {
  it('are two so far, each with a name and one sentence about it', () => {
    expect(SUPPLIED.map((p) => [p.id, p.name])).toEqual([
      ['positions', 'Who holds which position'],
      ['timeline', 'Timeline of events'],
    ]);
    for (const p of SUPPLIED) expect(p.description).toMatch(/^[^.]+\.$/);
  });

  it('pass the check of a typed question', () => {
    for (const p of SUPPLIED) expect(parseQuestion(p.values)).toMatchObject({ ok: true });
  });

  it('have the number they had when their wording was last changed', () => {
    for (const p of SUPPLIED) {
      const checksum = createHash('sha256').update(JSON.stringify(p.values)).digest('hex');
      expect(
        { wording: p.wording, checksum },
        `The wording of “${p.name}” has changed. Raise its wording number in src/server/questions/supplied.ts, then put the new number and the checksum from this failure into this test.`,
      ).toEqual(WORDINGS[p.id]);
    }
  });

  it('keep the two kinds of position apart, and the quote, channel and date out of the columns', () => {
    const positions = SUPPLIED[0]!.values;
    expect(positions.columns.map((c) => c.name)).toEqual(['who', 'position', 'towards what', 'how firmly', 'who says it']);
    expect(positions.columns.at(-1)).toMatchObject({ type: 'list', values: ['says it', 'reported by others', 'claimed by an opponent'] });
    expect(SUPPLIED[1]!.values.columns.map((c) => c.name)).toEqual(['what happened', 'when', 'where', 'who says so']);
    for (const p of SUPPLIED) {
      for (const c of p.values.columns) expect(['quote', 'channel', 'date']).not.toContain(c.name);
    }
  });
});
