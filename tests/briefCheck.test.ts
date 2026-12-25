import { describe, expect, it } from 'vitest';
import { checkBrief, checkBriefLanguage } from '../src/shared/briefCheck.js';
import type { ProjectBrief } from '../src/shared/types.js';

const GOOD: ProjectBrief = {
  description: 'Ich verfolge die Zentralbanken.',
  answers: [{ questionId: 'q1', question: 'Welche?', answer: 'EZB und Fed', how: 'own' }],
  keywords: ['rates', 'inflación'],
  topicStatement: 'News about central bank policy and interest rates in Europe.',
  coverage: ['Rate decisions by the main central banks', 'Inflation figures and forecasts'],
  sections: ['Decisions', 'Markets', 'Outlook'],
  filterRules: ['Drop posts that only advertise paid courses'],
  sourceNote: 'Most channels are run by the banks themselves.',
};
const with_ = (patch: Partial<ProjectBrief>): ProjectBrief => ({ ...GOOD, ...patch });

describe('brief check', () => {
  it('has no warnings for a good brief', () => {
    expect(checkBrief(GOOD, 'en')).toEqual([]);
    expect(checkBrief(GOOD, 'auto')).toEqual([]);
  });

  describe('1. language', () => {
    it.each([
      ['topic statement', with_({ topicStatement: 'Noticias sobre la política de los bancos centrales y los tipos de interés.' }), /topic statement/i],
      ['coverage topic', with_({ coverage: ['Las decisiones de los bancos centrales sobre los tipos'] }), /coverage/i],
      ['section', with_({ sections: ['Decisions', 'Markets', 'Los mercados de la semana en Europa'] }), /section/i],
      ['filter rule', with_({ filterRules: ['Descartar publicaciones que solo anuncian cursos de pago'] }), /filter rule/i],
      ['source note', with_({ sourceNote: 'La mayoría de los canales pertenecen a los propios bancos.' }), /source note/i],
    ])('flags a %s in another language', (_n, brief, field) => {
      const warnings = checkBrief(brief, 'en');
      expect(warnings.some((w) => /language/i.test(w) && field.test(w))).toBe(true);
    });

    it('skips text under four words', () => {
      expect(checkBrief(with_({ sections: ['Decisions', 'Markets', 'Los mercados'] }), 'en')).toEqual([]);
    });

    it('exempts keywords', () => {
      expect(checkBrief(with_({ keywords: ['los bancos centrales de la zona'] }), 'en')).toEqual([]);
    });

    it('on auto, flags fields that disagree with each other', () => {
      const warnings = checkBrief(
        with_({ sourceNote: 'La mayoría de los canales pertenecen a los propios bancos.' }),
        'auto',
      );
      expect(warnings.some((w) => /language/i.test(w) && /source note/i.test(w))).toBe(true);
    });

    it('on auto, accepts fields that agree in another language', () => {
      const es = with_({
        topicStatement: 'Noticias sobre la política de los bancos centrales y los tipos de interés.',
        coverage: ['Las decisiones de los bancos centrales sobre los tipos'],
        sections: ['Decisiones', 'Mercados', 'Perspectivas'],
        filterRules: ['Descartar publicaciones que solo anuncian cursos de pago'],
        sourceNote: 'La mayoría de los canales pertenecen a los propios bancos.',
      });
      expect(checkBrief(es, 'auto')).toEqual([]);
      expect(checkBrief(es, 'es')).toEqual([]);
    });
  });

  describe('1b. short non-English briefs', () => {
    const venezuela = with_({
      topicStatement: 'Noticias sobre la situación política y económica de Venezuela.',
      coverage: [
        'Presos políticos y excarcelaciones recientes',
        'Sanciones petroleras de Estados Unidos',
        'Economía venezolana, inflación y deuda externa',
        'Economía y deuda',
        'Migración y frontera con Colombia',
      ],
      sections: ['Política', 'Economía', 'Sociedad'],
      filterRules: ['Descartar publicaciones que solo repiten consignas sin datos'],
      sourceNote: 'La mayoría de los canales son medios independientes.',
    });

    it.each(['es', 'auto'])('gives no language warning for a Spanish brief (digest language %s)', (language) => {
      expect(checkBrief(venezuela, language).filter((w) => /^Language/.test(w))).toEqual([]);
    });

    it.each([
      ['pt', 'Reforma tributária no Congresso Nacional'],
      ['pl', 'Wybory prezydenckie i kampania wyborcza kandydatów'],
      ['tr', 'Merkez Bankası faiz kararları ve enflasyon'],
    ])('gives no language warning for a short %s topic', (language, topic) => {
      const brief = with_({ topicStatement: undefined, coverage: [topic], sections: undefined, filterRules: [], sourceNote: undefined });
      expect(checkBrief(brief, language).filter((w) => /^Language/.test(w))).toEqual([]);
    });
  });

  describe('the language rule on its own', () => {
    it('returns only the language warnings, which checkBrief also returns', () => {
      const brief = with_({ sourceNote: 'La mayoría de los canales pertenecen a los propios bancos.', sections: ['A'] });
      const only = checkBriefLanguage(brief, 'en');
      expect(only).toHaveLength(1);
      expect(only[0]).toMatch(/source note/);
      expect(checkBrief(brief, 'en')).toEqual(expect.arrayContaining(only));
      expect(checkBrief(brief, 'en').length).toBeGreaterThan(1);
    });
  });

  describe('2. coverage', () => {
    it('flags more than five topics, not five', () => {
      const five = ['One topic here', 'Two topic here', 'Three topic here', 'Four topic here', 'Five topic here'];
      expect(checkBrief(with_({ coverage: five }), 'en')).toEqual([]);
      const warnings = checkBrief(with_({ coverage: [...five, 'Six topic here'] }), 'en');
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toMatch(/coverage/i);
      expect(warnings[0]).toMatch(/6/);
    });
  });

  describe('3. sections', () => {
    it.each([
      [['A', 'B']],
      [['A', 'B', 'C', 'D', 'E', 'F']],
    ])('flags %j', (sections) => {
      const warnings = checkBrief(with_({ sections }), 'en');
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toMatch(/sections/i);
    });
    it.each([[3], [4], [5]])('accepts %i sections', (n) => {
      expect(checkBrief(with_({ sections: ['A', 'B', 'C', 'D', 'E'].slice(0, n) }), 'en')).toEqual([]);
    });
    it('does not count blank entries and does not check an absent list', () => {
      expect(checkBrief(with_({ sections: ['A', 'B', ''] }), 'en')).toHaveLength(1);
      expect(checkBrief(with_({ sections: undefined }), 'en')).toEqual([]);
    });

    it('says that there are none yet, and not “0 sections”, as on a new project made from a check', () => {
      expect(checkBrief(with_({ sections: [] }), 'en')).toEqual(['Sections: none yet; add 3 to 5.']);
    });
  });

  describe('4. vague words', () => {
    it.each([
      ['topic statement', with_({ topicStatement: 'Important news about the central banks and rates.' })],
      ['coverage', with_({ coverage: ['Interesting central bank decisions this year'] })],
      ['filter rule', with_({ filterRules: ['Drop posts that are about various unrelated things'] })],
    ])('flags a vague word in the %s and names it', (_n, brief) => {
      const warnings = checkBrief(brief, 'en');
      expect(warnings.some((w) => /vague/i.test(w) && /"(important|interesting|various)"/i.test(w))).toBe(true);
    });
    it.each([
      ['en', 'Drop posts that make claims that are not verified', 'verified'],
      ['es', 'Descartar publicaciones con información no verificable', 'verificable'],
    ])('flags verification words in %s', (lang, rule, word) => {
      const warnings = checkBrief(with_({ filterRules: [rule] }), lang);
      expect(warnings.some((w) => /vague/i.test(w) && w.includes(`"${word}"`))).toBe(true);
    });
    it('does not look in the sections or the source note', () => {
      const warnings = checkBrief(with_({ sourceNote: 'Some important channels are run by the banks.' }), 'en');
      expect(warnings.some((w) => /vague/i.test(w))).toBe(false);
    });
    it('uses the digest language\'s words', () => {
      const warnings = checkBrief(with_({ topicStatement: 'Noticias importantes sobre los bancos centrales y los tipos.' }), 'es');
      expect(warnings.some((w) => /vague/i.test(w) && /"importantes"/.test(w))).toBe(true);
    });
  });

  describe('time span wording', () => {
    it('calls the project default the lookback, never the time window', () => {
      const w = checkBrief(with_({ topicStatement: 'Central bank news from the last 7 days in Europe.' }), 'en').join(' ');
      expect(w).toMatch(/lookback/);
      expect(w).not.toMatch(/time window/i);
    });
  });

  describe('language setting', () => {
    it.each(['constructor', 'toString', '__proto__', 'hasOwnProperty', 'klingon'])('treats %s as auto', (setting) => {
      expect(() => checkBrief(GOOD, setting)).not.toThrow();
      expect(checkBrief(GOOD, setting)).toEqual(checkBrief(GOOD, 'auto'));
    });
    it('names the other fields in a sentence on auto', () => {
      const w = checkBrief(with_({ sourceNote: 'La mayoría de los canales pertenecen a los propios bancos.' }), 'auto');
      expect(w).toContain('Language: the source note looks Spanish, unlike the other fields (English).');
    });
  });

  describe('5. writing instructions', () => {
    it.each([
      ['topic statement', with_({ topicStatement: 'Write news about the central banks and interest rates.' })],
      ['coverage', with_({ coverage: ['Rate decisions in a formal tone please'] })],
      ['source note', with_({ sourceNote: 'Use a concise style, the channels are run by banks.' })],
      ['filter rule', with_({ filterRules: ['Drop posts that are not written in a formal style'] })],
    ])('flags a writing instruction in the %s', (_n, brief) => {
      const warnings = checkBrief(brief, 'en');
      expect(warnings.some((w) => /writing instruction/i.test(w))).toBe(true);
    });
    it('does not look in the sections', () => {
      const warnings = checkBrief(with_({ sections: ['Style', 'Markets', 'Outlook'] }), 'en');
      expect(warnings.some((w) => /writing instruction/i.test(w))).toBe(false);
    });
  });

  describe('6. time spans', () => {
    it.each([
      ['topic statement', with_({ topicStatement: 'Central bank news from the last 7 days in Europe.' })],
      ['coverage', with_({ coverage: ['Rate decisions of the last 2 weeks at the banks'] })],
      ['section', with_({ sections: ['Decisions', 'Markets', 'News of today'] })],
      ['filter rule', with_({ filterRules: ['Drop posts that are older than 24 hours'] })],
      ['source note', with_({ sourceNote: 'Channels that posted in the last 3 months are run by banks.' })],
      ['keyword', with_({ keywords: ['rates', 'last 7 days'] })],
    ])('flags a time span in the %s', (_n, brief) => {
      expect(checkBrief(brief, 'en').some((w) => /time span/i.test(w))).toBe(true);
    });
  });

  describe('7. filter rule wording', () => {
    it('flags a rule that does not start with the drop phrase', () => {
      const warnings = checkBrief(with_({ filterRules: ['Drop posts that sell courses', 'Ads and sponsored content'] }), 'en');
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toMatch(/Ads and sponsored content/);
      expect(warnings[0]).toMatch(/Drop posts that/);
    });
    it('uses the digest language\'s drop phrase', () => {
      const es = with_({ filterRules: ['Descartar publicaciones que solo anuncian cursos de pago'] });
      expect(checkBrief(es, 'es').some((w) => /drop phrase|start with/i.test(w))).toBe(false);
      expect(checkBrief(es, 'en').some((w) => /start with/i.test(w))).toBe(true);
    });
    it('flags old exclusions read as filter rules', () => {
      const old: ProjectBrief = { description: '', answers: [], keywords: [], topicStatement: 'Central bank news and policy for Europe.', exclusions: ['crypto', 'memes'] };
      const warnings = checkBrief(old, 'en');
      expect(warnings.filter((w) => /start with/i.test(w))).toHaveLength(2);
    });
    it('ignores blank rules', () => {
      expect(checkBrief(with_({ filterRules: [''] }), 'en')).toEqual([]);
    });
  });

  it('never checks the description or the interview answers', () => {
    const noisy = with_({
      description: 'Write important stuff from the last 7 days in a formal style, por favor, los bancos centrales.',
      answers: [
        { questionId: 'q1', question: 'Wie lange?', answer: 'Die letzten 7 Tage, wichtige Dinge, schreibe knapp', how: 'own' },
      ],
    });
    expect(checkBrief(noisy, 'en')).toEqual([]);
  });
});
