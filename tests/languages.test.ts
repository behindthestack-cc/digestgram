import { describe, expect, it } from 'vitest';
import { LANGUAGES, LANGUAGE_CODES, detectLanguage, matchLanguageName } from '../src/shared/languages.js';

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
    expect(e.instructionSentence.length).toBeGreaterThan(20);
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
    expect(detectLanguage(e.instructionSentence)).toBe(code);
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

  it('falls back to Russian, never English, for unclear Cyrillic', () => {
    expect(detectLanguage('Привет')).toBe('ru');
    expect(detectLanguage('Бла бла')).toBe('ru');
  });

  it('tells Ukrainian from Russian on short text', () => {
    expect(detectLanguage('Це їх вибір, який ми поважаємо')).toBe('uk');
    expect(detectLanguage('Это их выбор, который мы уважаем')).toBe('ru');
  });

  it.each([
    ['empty', ''],
    ['digits and links', '12345 https://t.me/x 67890'],
    ['unknown latin words', 'Zork blimf quandle vexo'],
    ['a tie on one shared stopword', 'Messi en Paris'],
    ['one stopword hit only', 'Ukraine war frontline updates'],
    ['one hit again', 'Tesla a Berlin'],
    ['italian-looking loan word', 'Post-election protests, Georgian opposition'],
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
    ['по-русски', 'ru'],
    ['по русски', 'ru'],
    ['по украински', 'uk'],
    ['по-польски', 'pl'],
    ['po-polsku', 'pl'],
    ['українською', 'uk'],
    ['Українською, будь ласка', 'uk'],
    ['По-русски, пожалуйста', 'ru'],
    ['по-английски', 'en'],
    ['на английском', 'en'],
    ['англійською', 'en'],
    ['по-испански', 'es'],
    ['на испанском', 'es'],
    ['іспанською', 'es'],
    ['по-украински', 'uk'],
    ['на русском', 'ru'],
    ['по-немецки', 'de'],
    ['по-французски', 'fr'],
    ['по-итальянски', 'it'],
    ['по-португальски', 'pt'],
    ['по-польски', 'pl'],
    ['по-нидерландски', 'nl'],
    ['по-турецки', 'tr'],
    ['турецькою', 'tr'],
    ['Deutsch', 'de'],
    ['Türkçe', 'tr'],
    ['Nederlands', 'nl'],
    ['português', 'pt'],
    ['English', 'en'],
    ['английский', 'en'],
    ['англійська', 'en'],
    ['Englisch', 'en'],
    ['anglais', 'en'],
    ['inglés', 'en'],
    ['inglês', 'en'],
    ['испанский', 'es'],
    ['іспанська', 'es'],
    ['украинский', 'uk'],
    ['польский', 'pl'],
    ['турецька', 'tr'],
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

const TIME_SPANS: Record<string, { yes: string[]; no: string[] }> = {
  en: { yes: ['last week', 'past 3 days', 'today', '48 hours'], no: ['the government announced prices'] },
  ru: { yes: ['за последние 3 дня', 'сегодня', 'вчера', 'на этой неделе', 'последние дни', '7 дней', 'за последнюю неделю', 'за последний месяц', 'за последние 5 лет'], no: ['правительство объявило цены', '2 части', 'в 3 частях', 'последние части', 'последний годовой отчёт', 'последняя годовщина', 'последний дневной выпуск', 'последний летний сезон'] },
  uk: { yes: ['за останні дні', 'останні тижні', 'сьогодні', 'вчора', 'цього тижня', '7 днів', 'за останній тиждень', 'за останній місяць', 'за останню добу', 'останні 2 доби'], no: ['уряд оголосив ціни', 'остання добірка новин', 'останні добрі новини'] },
  es: { yes: ['últimos 7 días', 'últimas semanas', 'la última semana', 'hoy', 'ayer', 'la semana pasada', 'el mes pasado', 'último mes'], no: ['el gobierno anunció precios'] },
  de: { yes: ['letzte Woche', 'in den letzten 3 Tagen', 'heute', 'gestern'], no: ['die Regierung kündigte Preise an'] },
  fr: { yes: ['dernières heures', 'les 3 derniers jours', "aujourd'hui", 'hier', 'la semaine dernière', 'le mois dernier', 'dernière année'], no: ['le gouvernement a annoncé des prix'] },
  it: { yes: ['ultime ore', 'ultimi 7 giorni', 'oggi', 'ieri', 'la settimana scorsa', 'nell\'ultima settimana', 'ultimo mese'], no: ['il governo ha annunciato i prezzi'] },
  pt: { yes: ['últimas horas', 'últimos 7 dias', 'hoje', 'ontem', 'a semana passada', 'o mês passado', 'último mês'], no: ['o governo anunciou preços'] },
  pl: { yes: ['dziś', 'dzisiaj', 'wczoraj', 'ostatnie 3 dni', 'ostatnich tygodni', 'w ostatnim tygodniu', 'ostatniej doby', 'ostatniej godzinie', 'ostatnim roku', 'ostatnia doba', 'przez ostatnią dobę'], no: ['rząd ogłosił ceny'] },
  nl: { yes: ['afgelopen week', 'laatste 3 dagen', 'vandaag', 'gisteren'], no: ['de regering kondigde prijzen aan'] },
  tr: { yes: ['son 3 gün', 'bugün', 'dün', 'bu hafta'], no: ['hükümet fiyatları açıkladı'] },
};

describe('time-span patterns', () => {
  it.each(CODES)('%s matches realistic phrases and not unrelated text', (code) => {
    const e = LANGUAGES[code as keyof typeof LANGUAGES];
    const hit = (t: string) => e.timeSpanPatterns.some((re) => re.test(t));
    for (const t of TIME_SPANS[code]!.yes) expect(hit(t), t).toBe(true);
    for (const t of TIME_SPANS[code]!.no) expect(hit(t), t).toBe(false);
  });
});
