import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { SUPPLIED } from '../../src/server/questions/supplied.js';
import { parseQuestion } from '../../src/server/questions/request.js';

/**
 * The questions the app brings along (#111). Their wording has a number of its own: a result names
 * it, and a saved copy says when the original was improved. This notices a wording that changed
 * without its number.
 */

const WORDINGS: Record<string, { wording: number; checksum: string }> = {
  positions: { wording: 2, checksum: '81dfc2163cab6ba9d7f646795bb6e595e6ea37e09eabdd70f4a606b1beda633c' },
  timeline: { wording: 2, checksum: 'b78aac2abce518b4c78a3abbe9e1811642a3a1bfcb5ea0635fbfe6f203616b0c' },
  reaction: { wording: 1, checksum: '98bd22523b86fc1605d48c7e6566ad5215e45eb18d8887a8ad9438e4003a441c' },
};

describe('the supplied prompts', () => {
  it('are three so far, each with a name and one sentence about it', () => {
    expect(SUPPLIED.map((p) => [p.id, p.name])).toEqual([
      ['positions', 'Who holds which position'],
      ['timeline', 'Timeline of events'],
      ['reaction', 'Reaction in the comments'],
    ]);
    expect(SUPPLIED.filter((p) => p.needsComments).map((p) => p.id)).toEqual(['reaction']);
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

  it('ask of the commenters how they take a post, about what, why and in what tone', () => {
    const reaction = SUPPLIED[2]!.values;
    expect(reaction.columns.map((c) => c.name)).toEqual(['aimed at', 'target', 'argument', 'tone']);
    // The side towards the post is no column of the reader's: the app has it from Jev.
    expect(reaction.columns[0]!.values).toEqual(['the post or what it reports', 'another comment or commenter', 'something else']);
    expect(reaction.question).toContain('the commenters under these posts');
  });
});
