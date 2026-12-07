import { describe, expect, it, vi } from 'vitest';
import { expectGoldenText, fixedChannels, fixedWindow, writerPosts } from './helpers/realProjectsOracle.js';
import { LANGUAGES, LANGUAGE_CODES } from '../src/shared/languages.js';

/**
 * Spec #38, ticket #45: the writer is told the digest language as the language's instruction
 * sentence. "auto" detects it from the first 20 posts of the writer selection and falls back to English.
 */

type Recorded = { system?: string; user: string };
const recorded: Recorded[] = [];

vi.mock('../src/server/llm.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/server/llm.js')>();
  return {
    ...actual,
    chat: vi.fn(async (opts: Recorded) => {
      recorded.push(opts);
      return { text: '{}', usage: { inputTokens: 1, outputTokens: 1, costUsd: 0 }, model: 'test/model' };
    }),
  };
});

const { writeDigest, systemPrompt } = await import('../src/server/pipeline/writer.js');
const { loadConfig } = await import('../src/server/config.js');
loadConfig();

const SAMPLES: Record<string, string> = {
  es: 'El gobierno anunció ayer que los precios de la energía subirán en el próximo trimestre, mientras la oposición critica la medida por falta de transparencia.',
  de: 'Die Bundesregierung hat gestern angekündigt, dass die Energiepreise im nächsten Quartal steigen werden, während die Opposition die Maßnahme kritisiert.',
  fr: 'Le gouvernement a annoncé hier que les prix de l’énergie vont augmenter au prochain trimestre, alors que l’opposition critique cette mesure.',
  pt: 'O governo anunciou ontem que os preços da energia vão subir no próximo trimestre, enquanto a oposição critica a medida por falta de transparência.',
  it: 'Il governo ha annunciato ieri che i prezzi dell’energia aumenteranno nel prossimo trimestre, mentre l’opposizione critica la misura.',
  pl: 'Rząd ogłosił wczoraj, że ceny energii wzrosną w przyszłym kwartale, podczas gdy opozycja krytykuje tę decyzję za brak przejrzystości.',
  nl: 'De regering heeft gisteren aangekondigd dat de energieprijzen volgend kwartaal zullen stijgen, terwijl de oppositie de maatregel bekritiseert.',
  tr: 'Hükümet dün, enerji fiyatlarının gelecek çeyrekte artacağını açıkladı; muhalefet ise bu kararı şeffaflık eksikliği nedeniyle eleştiriyor.',
  ru: 'Правительство вчера объявило, что цены на энергию вырастут в следующем квартале, в то время как оппозиция критикует это решение.',
  uk: 'Уряд учора оголосив, що ціни на енергію зростуть у наступному кварталі, тоді як опозиція критикує це рішення через брак прозорості.',
  en: 'The government announced yesterday that energy prices will rise next quarter, while the opposition criticises the measure for a lack of transparency.',
};

function input(language: string, texts: string[]) {
  return {
    projectName: 'Bubble',
    topic: 'Topic',
    coverage: [],
    sections: [],
    sourceNote: '',
    language,
    ...fixedWindow,
    channels: fixedChannels,
    posts: writerPosts(texts),
  };
}

async function systemSentToWriter(language: string, texts: string[]): Promise<string> {
  recorded.length = 0;
  await writeDigest(input(language, texts) as never).catch(() => undefined); // the stub answers `{}`
  expect(recorded.length).toBeGreaterThanOrEqual(1);
  return recorded[0]!.system!;
}

describe('the writer is told the digest language as an instruction sentence', () => {
  it('has a sample for every language of the table', () => {
    expect(Object.keys(SAMPLES).sort()).toEqual([...LANGUAGE_CODES].sort());
  });

  it.each(Object.entries(SAMPLES))('auto resolves %s posts to that language', async (code, text) => {
    const system = await systemSentToWriter('auto', [text, text, text]);
    expect(system).toContain(LANGUAGES[code as keyof typeof LANGUAGES].instructionSentence);
    expect(system).not.toContain('Write every string in');
  });

  it.each(LANGUAGE_CODES)('a chosen %s needs no detection', async (code) => {
    const system = await systemSentToWriter(code, [SAMPLES.en!]);
    expect(system).toContain(LANGUAGES[code].instructionSentence);
  });

  it('falls back to English when auto finds no text to detect', async () => {
    expect(await systemSentToWriter('auto', ['', '😀'])).toContain(LANGUAGES.en.instructionSentence);
  });

  it('detects from the first 20 posts only', async () => {
    const english = Array.from({ length: 20 }, () => SAMPLES.en!);
    const spanish = Array.from({ length: 25 }, () => SAMPLES.es!);
    expect(await systemSentToWriter('auto', [...english, ...spanish])).toContain(LANGUAGES.en.instructionSentence);
  });

  it('passes a stored language outside the table to the writer as is', async () => {
    const system = await systemSentToWriter('ja', [SAMPLES.es!]);
    expect(system).toContain('- Write every string in ja.');
    expect(system).not.toContain(LANGUAGES.es.instructionSentence);
    expect(await systemSentToWriter('Spanish', [SAMPLES.es!])).toContain('- Write every string in Spanish.');
  });

  it('treats a blank stored language as auto', async () => {
    expect(await systemSentToWriter('  ', [SAMPLES.es!, SAMPLES.es!])).toContain(LANGUAGES.es.instructionSentence);
  });

  it.each(LANGUAGE_CODES)('system prompt snapshot: %s', (code) => {
    expectGoldenText(`writer-system.${code}.txt`, systemPrompt(code));
  });
});
