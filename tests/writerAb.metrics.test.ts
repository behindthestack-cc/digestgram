import { describe, expect, it } from 'vitest';
import {
  attributionsPerParagraph,
  digestProse,
  measureDigest,
  numbersInSentence,
  sentenceLengthStats,
  splitSentences,
  spellingErrors,
} from '../scripts/writerAb/metrics.js';
import type { DigestDoc } from '../src/shared/types.js';

/** The writer A/B script's metric functions (spec #38, ticket #56): style rules measured, not believed. */

function doc(paragraphs: string[], extra: Partial<DigestDoc> = {}): DigestDoc {
  return {
    title: 'Title of the digest',
    subtitle: '',
    summary: 'A summary sentence for the window.',
    themes: [],
    sections: [{ id: 'what_happened', heading: 'What happened', blocks: paragraphs.map((text) => ({ type: 'paragraph' as const, text })) }],
    notable: [],
    ...extra,
  };
}

describe('splitSentences', () => {
  it('splits on sentence ends and keeps decimals and abbreviation-free numbers whole', () => {
    expect(splitSentences('The rate rose to 4.5% today. Markets fell! Was it expected? Yes.')).toEqual([
      'The rate rose to 4.5% today.',
      'Markets fell!',
      'Was it expected?',
      'Yes.',
    ]);
  });

  it('splits Spanish and Russian text, inverted marks included', () => {
    expect(splitSentences('El banco subió la tasa. ¿Fue esperado? Sí.')).toHaveLength(3);
    expect(splitSentences('Банк повысил ставку на 2 пункта. Рынки упали.')).toHaveLength(2);
  });

  it('ignores markdown emphasis marks', () => {
    expect(splitSentences('The **bank** raised *rates*.')).toEqual(['The bank raised rates.']);
  });
});

describe('sentenceLengthStats', () => {
  it('gives the average and the p90 (nearest rank) of words per sentence', () => {
    const sentences = Array.from({ length: 10 }, (_, i) => Array(i + 1).fill('word').join(' ') + '.');
    expect(sentenceLengthStats(sentences)).toEqual({ count: 10, average: 5.5, p90: 9 });
  });

  it('is zero for no sentences', () => {
    expect(sentenceLengthStats([])).toEqual({ count: 0, average: 0, p90: 0 });
  });
});

describe('numbersInSentence', () => {
  it('counts numbers, decimals and times as one each', () => {
    expect(numbersInSentence('Rates rose 0.5 points to 4.5% on 12 March at 10:30.')).toBe(4);
    expect(numbersInSentence('No figures here.')).toBe(0);
  });
});

describe('attributionsPerParagraph', () => {
  it('counts English attributions per paragraph', () => {
    const paragraphs = [
      'The bank raised rates, according to Reuters. The minister said the move was needed, TASS reported.',
      'Exports fell by 3%.',
    ];
    expect(attributionsPerParagraph(paragraphs, 'en')).toEqual({ perParagraph: [3, 0], average: 1.5, supported: true });
  });

  it('does not count "per cent", "via the" or "United States" as attributions', () => {
    for (const text of ['Inflation rose 3 per cent in March.', 'Goods travel via the canal.', 'The United States raised tariffs on steel.']) {
      expect(attributionsPerParagraph([text], 'en').perParagraph).toEqual([0]);
    }
  });

  it('counts real English attributions, a capitalised source after per or via included', () => {
    expect(attributionsPerParagraph(['Prices rose, according to Reuters.'], 'en').perParagraph).toEqual([1]);
    expect(attributionsPerParagraph(['The ministry said the plan is final.'], 'en').perParagraph).toEqual([1]);
    expect(attributionsPerParagraph(['Per Reuters, prices rose.'], 'en').perParagraph).toEqual([1]);
    expect(attributionsPerParagraph(['Prices rose, via Reuters.'], 'en').perParagraph).toEqual([1]);
    expect(attributionsPerParagraph(['According to the ministry, prices rose.'], 'en').perParagraph).toEqual([1]);
  });

  it('does not count the noun "states" or "via" before a tool, and counts a sentence-opening "Citing"', () => {
    for (const text of ['EU member states agreed on new tariffs.', 'Gulf states raised output.', 'The release ships via Composer.', 'PHP 9 ships via PECL.']) {
      expect(attributionsPerParagraph([text], 'en').perParagraph).toEqual([0]);
    }
    expect(attributionsPerParagraph(['Citing Reuters, the paper raised its forecast.'], 'en').perParagraph).toEqual([1]);
    expect(attributionsPerParagraph(['The ministry states that the plan is final.'], 'en').perParagraph).toEqual([1]);
    expect(attributionsPerParagraph(['Via Reuters, prices rose.'], 'en').perParagraph).toEqual([1]);
  });

  it('counts Spanish attributions', () => {
    const r = attributionsPerParagraph(['Según Reuters, el banco subió la tasa. El ministro afirmó que era necesario.'], 'es');
    expect(r).toMatchObject({ perParagraph: [2], supported: true });
  });

  it('counts Russian attributions', () => {
    const r = attributionsPerParagraph(['По данным Reuters, банк повысил ставку. Министр заявил, что это необходимо.'], 'ru');
    expect(r).toMatchObject({ perParagraph: [2], supported: true });
  });

  it('says a language has no patterns instead of reporting zero', () => {
    expect(attributionsPerParagraph(['Der Minister sagte etwas.'], 'de')).toMatchObject({ supported: false });
  });
});

describe('digestProse', () => {
  it('collects the paragraphs, and every prose string for sentences', () => {
    const d = doc(['First paragraph here.'], {
      sections: [
        {
          id: 's',
          heading: 'Heading',
          blocks: [
            { type: 'paragraph', text: 'First paragraph here.' },
            { type: 'bullets', items: ['One bullet.', 'Two bullet.'] },
            { type: 'callout', title: 'Label', text: 'A callout text.' },
            { type: 'quote', text: 'A verbatim quote.', postId: '1:2' },
          ],
        },
      ],
      notable: [{ postId: '1:2', why: 'Worth reading.' }],
    });
    const prose = digestProse(d);
    expect(prose.paragraphs).toEqual(['First paragraph here.']);
    expect(prose.strings).toEqual(
      expect.arrayContaining(['Title of the digest', 'A summary sentence for the window.', 'Heading', 'First paragraph here.', 'One bullet.', 'Label', 'A callout text.', 'Worth reading.']),
    );
    expect(prose.sentences).not.toContain('A verbatim quote.');
  });
});

describe('spellingErrors', () => {
  const checker = { correct: (w: string) => ['the', 'bank', 'raised', 'rate', 'on', 'tuesday'].includes(w.toLowerCase()) };

  it('counts words the dictionary rejects', () => {
    expect(spellingErrors(['The bank raisd its rate.'], checker)).toBe(2);
  });

  it('counts glued words', () => {
    expect(spellingErrors(['The bank raised its rate onTuesday.'], { correct: (w) => w !== 'onTuesday' })).toBe(1);
  });

  it('checks each part of a hyphenated word', () => {
    const known = new Set(['из', 'за', 'по', 'прежнему', 'long', 'term', 'plan']);
    const checker = { correct: (w: string) => known.has(w) };
    expect(spellingErrors(['из-за по-прежнему long-term plan'], checker)).toBe(0);
    expect(spellingErrors(['из-зa plan'], checker)).toBe(1);
  });

  it('accepts a hyphenated word the dictionary knows whole', () => {
    expect(spellingErrors(['well-known'], { correct: (w) => w === 'well-known' })).toBe(0);
  });

  it('skips capitalised words, handles, links, numbers and one-letter tokens', () => {
    expect(spellingErrors(['Reuters qwx @someone https://example.com/x 5G 10:30 a B'], { correct: () => false })).toBe(1);
  });
});

describe('measureDigest', () => {
  it('measures one digest: attributions, sentence length, sentences over two numbers', () => {
    const d = doc(['The bank said rates rose 1 point to 4.5% on 12 March. Exports fell.'], { summary: 'Short summary.' });
    const m = measureDigest(d, 'en');
    expect(m.attributions).toMatchObject({ perParagraph: [1], supported: true });
    expect(m.sentencesOverTwoNumbers).toBe(1);
    expect(m.sentenceLength.count).toBeGreaterThanOrEqual(3);
  });
});
