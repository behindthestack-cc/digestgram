import { describe, expect, it } from 'vitest';
import { applyProofread } from '../src/server/pipeline/proofread.js';
import type { DigestDoc } from '../src/shared/types.js';

/** The guard of the proofreading pass: a string whose facts or length changed keeps its original. */
function docWith(text: string, extra: Partial<DigestDoc> = {}): DigestDoc {
  return {
    title: 'Central banks tighten',
    subtitle: 'A week of decisions',
    summary: 'Three decisions landed and payment fees moved this week.',
    themes: ['rates'],
    sections: [{ id: 'what_happened', heading: 'What happened', blocks: [{ type: 'paragraph', text }] }],
    notable: [{ postId: '12:3', why: 'First detailed breakdown.' }],
    ...extra,
  };
}

function paragraph(doc: DigestDoc): string {
  const block = doc.sections[0]!.blocks[0]!;
  return block.type === 'paragraph' ? block.text : '';
}

const ORIGINAL = 'The bank raised its rate to 4.5% on 12 March, said @centralbank at https://example.com/rates today.';

describe('proofread guard', () => {
  it('takes a genuine spelling fix', () => {
    const original = docWith(ORIGINAL.replace('raised', 'raisd'));
    expect(paragraph(applyProofread(original, docWith(ORIGINAL)))).toBe(ORIGINAL);
  });

  it('takes a fix of glued words', () => {
    const original = docWith('The bank raised its rate onTuesday after thevote.');
    const out = applyProofread(original, docWith('The bank raised its rate on Tuesday after the vote.'));
    expect(paragraph(out)).toBe('The bank raised its rate on Tuesday after the vote.');
  });

  it('keeps the original when a number changed', () => {
    const out = applyProofread(docWith(ORIGINAL), docWith(ORIGINAL.replace('4.5%', '5.4%')));
    expect(paragraph(out)).toBe(ORIGINAL);
  });

  it('keeps the original when a number was dropped', () => {
    const out = applyProofread(docWith(ORIGINAL), docWith(ORIGINAL.replace(' on 12 March', ' in March')));
    expect(paragraph(out)).toBe(ORIGINAL);
  });

  it('keeps the original post id', () => {
    const original = docWith(ORIGINAL, { sections: [{ id: 's', heading: 'H', blocks: [{ type: 'quote', text: 'Quote.', postId: '12:3' }] }] });
    const proofed = docWith(ORIGINAL, { sections: [{ id: 's', heading: 'H', blocks: [{ type: 'quote', text: 'Quote.', postId: '12:4' }] }], notable: [{ postId: '99:9', why: 'First detailed breakdown.' }] });
    const out = applyProofread(original, proofed);
    expect(out.sections[0]!.blocks[0]).toEqual({ type: 'quote', text: 'Quote.', postId: '12:3' });
    expect(out.notable[0]!.postId).toBe('12:3');
  });

  it('keeps the original when a post id inside a string changed', () => {
    const original = docWith('See post 12:3 for the background of the decision.');
    const out = applyProofread(original, docWith('See post 12:4 for the background of the decision.'));
    expect(paragraph(out)).toBe('See post 12:3 for the background of the decision.');
  });

  it('keeps the original when a link changed', () => {
    const out = applyProofread(docWith(ORIGINAL), docWith(ORIGINAL.replace('example.com/rates', 'example.org/rates')));
    expect(paragraph(out)).toBe(ORIGINAL);
  });

  it('keeps the original when an @handle changed', () => {
    const out = applyProofread(docWith(ORIGINAL), docWith(ORIGINAL.replace('@centralbank', '@centralbanc')));
    expect(paragraph(out)).toBe(ORIGINAL);
  });

  it('keeps the original when the length grew by more than 15%', () => {
    const original = docWith('The bank raised its rate on Tuesday after the vote.');
    const longer = 'The bank raised its rate on Tuesday after the vote, a move that surprised markets widely.';
    expect(paragraph(applyProofread(original, docWith(longer)))).toBe('The bank raised its rate on Tuesday after the vote.');
  });

  it('keeps the original when the length shrank by more than 15%', () => {
    const original = docWith('The bank raised its rate on Tuesday after the vote.');
    expect(paragraph(applyProofread(original, docWith('The bank raised its rate.')))).toBe('The bank raised its rate on Tuesday after the vote.');
  });

  it('takes a change of exactly 15%', () => {
    const original = docWith('a'.repeat(20));
    expect(paragraph(applyProofread(original, docWith('a'.repeat(23))))).toBe('a'.repeat(23));
  });

  it('decides per string: a rejected string does not block its neighbours', () => {
    const original = docWith(ORIGINAL, { title: 'Central banks tihten' });
    const proofed = docWith(ORIGINAL.replace('4.5%', '5.4%'), { title: 'Central banks tighten' });
    const out = applyProofread(original, proofed);
    expect(paragraph(out)).toBe(ORIGINAL);
    expect(out.title).toBe('Central banks tighten');
  });

  it('takes back only string values, matched by path', () => {
    const original = docWith(ORIGINAL);
    const proofed = {
      ...docWith(ORIGINAL),
      title: 'Central banks tighten',
      extra: 'ignored',
      sections: [{ id: 'renamed', heading: 'What happened', blocks: [{ type: 'bullets', text: 'x' }, { type: 'paragraph', text: 'extra block' }] }],
    };
    const out = applyProofread(original, proofed);
    expect(out.sections).toEqual(original.sections);
    expect(out).not.toHaveProperty('extra');
  });

  it('keeps the original document when the answer is not a document', () => {
    const original = docWith(ORIGINAL);
    expect(applyProofread(original, 'nonsense')).toEqual(original);
    expect(applyProofread(original, null)).toEqual(original);
  });

  it('keeps the original when two numbers were swapped', () => {
    const original = docWith('Rates rose from 4.5 to 5.25 percent this week.');
    expect(paragraph(applyProofread(original, docWith('Rates rose from 5.25 to 4.5 percent this week.')))).toBe('Rates rose from 4.5 to 5.25 percent this week.');
  });

  it('keeps the original when two @handles were swapped', () => {
    const original = docWith('Both @alphanews and @betadesk reported the vote today.');
    expect(paragraph(applyProofread(original, docWith('Both @betadesk and @alphanews reported the vote today.')))).toBe('Both @alphanews and @betadesk reported the vote today.');
  });

  it('keeps the original when two links were swapped', () => {
    const original = docWith('Read https://a.example/one and https://b.example/two now.');
    expect(paragraph(applyProofread(original, docWith('Read https://b.example/two and https://a.example/one now.')))).toBe('Read https://a.example/one and https://b.example/two now.');
  });

  it('keeps the original array when the model dropped an item', () => {
    const original = docWith(ORIGINAL, { themes: ['alpha one', 'alpha two', 'alpha six'] });
    expect(applyProofread(original, docWith(ORIGINAL, { themes: ['alpha one', 'alpha six'] })).themes).toEqual(['alpha one', 'alpha two', 'alpha six']);
  });

  it('keeps the original array when the model added an item', () => {
    const original = docWith(ORIGINAL, { themes: ['alpha one', 'alpha two'] });
    expect(applyProofread(original, docWith(ORIGINAL, { themes: ['alpha six', 'alpha one', 'alpha two'] })).themes).toEqual(['alpha one', 'alpha two']);
  });
});
