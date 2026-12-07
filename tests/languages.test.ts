import { describe, expect, it } from 'vitest';
import { LANGUAGES, LANGUAGE_CODES, detectLanguage, matchLanguageName } from '../src/shared/languages';

const CODES = ['en', 'ru', 'uk', 'es', 'de', 'fr', 'it', 'pt', 'pl', 'nl', 'tr'];

describe('language table', () => {
  it('has an entry for exactly the eleven codes', () => {
    expect([...LANGUAGE_CODES].sort()).toEqual([...CODES].sort());
  });

  it.each(CODES)('%s has every part', (code) => {
    const e = LANGUAGES[code as keyof typeof LANGUAGES];
    expect(e.code).toBe(code);
    expect(e.label.length).toBeGreaterThan(0);
    expect(e.endonym.length).toBeGreaterThan(0);
    expect(e.names.length).toBeGreaterThan(0);
    expect(e.instruction.length).toBeGreaterThan(20);
    expect(e.stopwords.length).toBeGreaterThanOrEqual(15);
    expect(e.vagueWords.length).toBeGreaterThan(0);
    expect(e.writingInstructionWords.length).toBeGreaterThan(0);
    expect(e.timeSpanPatterns.length).toBeGreaterThan(0);
    expect(e.dropPhrase.length).toBeGreaterThan(5);
  });
});

describe('detector recognises the table', () => {
  it.each(CODES)('%s instruction sentence and drop phrase', (code) => {
    const e = LANGUAGES[code as keyof typeof LANGUAGES];
    expect(detectLanguage(e.instruction)).toBe(code);
    expect(detectLanguage(e.dropPhrase + ' …')).toBe(code);
  });
});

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

describe('auto-detection', () => {
  it.each(Object.entries(SAMPLES))('detects %s', (code, text) => {
    expect(detectLanguage(text)).toBe(code);
  });

  it('tells Ukrainian from Russian on short text', () => {
    expect(detectLanguage('Це їх вибір, який ми поважаємо')).toBe('uk');
    expect(detectLanguage('Это их выбор, который мы уважаем')).toBe('ru');
  });

  it.each([
    ['empty', ''],
    ['digits and links', '12345 https://t.me/x 67890'],
    ['unknown latin words', 'Zork blimf quandle vexo'],
    ['Chinese', '政府昨天宣布能源价格将在下个季度上涨'],
    ['Arabic', 'أعلنت الحكومة أمس أن أسعار الطاقة سترتفع'],
  ])('falls back to English for %s', (_n, text) => {
    expect(detectLanguage(text)).toBe('en');
  });
});

describe('name matching', () => {
  it.each([
    ['Spanish', 'es'],
    ['castellano', 'es'],
    ['Español', 'es'],
    ['es', 'es'],
    ['In Ukrainian, please', 'uk'],
    ['українська', 'uk'],
    ['русский', 'ru'],
    ['Deutsch', 'de'],
    ['Türkçe', 'tr'],
    ['Nederlands', 'nl'],
    ['português', 'pt'],
    ['English', 'en'],
  ])('%s -> %s', (answer, code) => {
    expect(matchLanguageName(answer)).toEqual({ status: 'match', code });
  });

  it('reports more than one language as ambiguous', () => {
    expect(matchLanguageName('Spanish and Portuguese')).toEqual({ status: 'ambiguous', codes: ['es', 'pt'] });
  });

  it.each(['Klingon', '', 'whatever the channels use'])('reports %j as unknown', (answer) => {
    expect(matchLanguageName(answer)).toEqual({ status: 'unknown' });
  });
});
