// The language table: one entry per digest language, shared by server and client.
// No runtime imports, nothing server-only.

export type LanguageCode = 'en' | 'ru' | 'uk' | 'es' | 'de' | 'fr' | 'it' | 'pt' | 'pl' | 'nl' | 'tr';

export interface LanguageEntry {
  code: LanguageCode;
  /** English label. */
  label: string;
  /** The language's own name for itself. */
  endonym: string;
  /** Name variants a user may answer with (matched case- and accent-insensitively). */
  names: string[];
  /** Written in this language: tells the writer to write natively. */
  instruction: string;
  stopwords: string[];
  vagueWords: string[];
  writingInstructionWords: string[];
  timeSpanPatterns: RegExp[];
  /** How a filter rule starts in this language. */
  dropPhrase: string;
}

const w = (s: string): string[] => s.split(/\s+/).filter(Boolean);

export const LANGUAGES: Record<LanguageCode, LanguageEntry> = {
  en: {
    code: 'en',
    label: 'English',
    endonym: 'English',
    names: ['english', 'inglese', 'en', 'eng'],
    instruction: 'Write everything in English, with the naturalness of a native journalist.',
    stopwords: w('the and of to in is that for with on as are was by this from at be have it not will which their has been but its they were than into about also after more other said'),
    vagueWords: w('important interesting relevant significant notable various some things stuff etc generally'),
    writingInstructionWords: w('write tone style concise formal casual voice bullet bullets paragraph paragraphs'),
    timeSpanPatterns: [/\b(last|past|previous)\s+(\d+\s+)?(hours?|days?|weeks?|months?|years?)\b/iu, /\b\d+\s*(hours?|days?|weeks?|months?)\b/iu, /\b(today|this week|this month|yesterday)\b/iu],
    dropPhrase: 'Drop posts that',
  },
  ru: {
    code: 'ru',
    label: 'Russian',
    endonym: 'Русский',
    names: ['russian', 'русский', 'по-русски', 'russisch', 'ruso', 'russe', 'russo', 'ru'],
    instruction: 'Пиши всё по-русски, с естественностью носителя языка, как журналист.',
    stopwords: w('и в не на что он с как это по но они к у из за от то все так его же для вы бы был было были при или уже если только после также которые этом'),
    vagueWords: w('важное важные интересное интересные разное всякое значимое релевантное прочее'),
    writingInstructionWords: w('пиши пишите напиши стиль тон тоне коротко кратко формально абзац абзацы пунктами'),
    timeSpanPatterns: [/\b(за\s+)?последни[хем]\s+(\d+\s+)?(час|дн|недел|месяц|год)/iu, /\b\d+\s*(час|дн|недел|месяц)/iu, /\b(сегодня|вчера|на этой неделе)\b/iu],
    dropPhrase: 'Исключать посты, которые',
  },
  uk: {
    code: 'uk',
    label: 'Ukrainian',
    endonym: 'Українська',
    names: ['ukrainian', 'українська', 'українською', 'украинский', 'ucraniano', 'ukrainisch', 'ukrainien', 'ucraino', 'uk', 'ua'],
    instruction: 'Пиши все українською мовою, з природністю журналіста, для якого вона рідна.',
    stopwords: w('і в не на що він з як це по але вони до у із за від то все так його же для ви би був було були при або вже якщо тільки після також які цьому та є їх'),
    vagueWords: w('важливе важливі цікаве цікаві різне всяке значуще релевантне інше'),
    writingInstructionWords: w('пиши пишіть напиши стиль тон тоні коротко стисло формально абзац абзаци пунктами'),
    timeSpanPatterns: [/\b(за\s+)?останні[хм]\s+(\d+\s+)?(годин|дн|тижн|місяц|рок)/iu, /\b\d+\s*(годин|дн|тижн|місяц)/iu, /\b(сьогодні|вчора|цього тижня)\b/iu],
    dropPhrase: 'Виключати дописи, які',
  },
  es: {
    code: 'es',
    label: 'Spanish',
    endonym: 'Español',
    names: ['spanish', 'español', 'espanol', 'castellano', 'spanisch', 'espagnol', 'spagnolo', 'espanhol', 'es', 'spa'],
    instruction: 'Escribe todo en español, con la naturalidad de un periodista nativo.',
    stopwords: w('el la los las de del que y en un una es por con para su al lo como más pero sus le ya o fue este ha sí porque esta son entre cuando muy sin sobre también me hasta hay donde quien desde todo nos durante todos uno les ni contra otros ese eso ante ellos e esto mí antes algunos qué unos yo otro otras otra él tanto esa estos mucho quienes nada muchos cual poco ella estar estas algunas algo nosotros publicaciones'),
    vagueWords: w('importante importantes interesante interesantes relevante relevantes varios varias cosas diversos'),
    writingInstructionWords: w('escribe escriba redacta estilo tono conciso formal párrafo párrafos viñetas'),
    timeSpanPatterns: [/\b(últimos?|últimas?|pasad[oa]s?)\s+(\d+\s+)?(horas?|días?|semanas?|meses|años?)\b/iu, /\b\d+\s*(horas?|días?|semanas?|meses)\b/iu, /\b(hoy|ayer|esta semana|este mes)\b/iu],
    dropPhrase: 'Descartar publicaciones que',
  },
  de: {
    code: 'de',
    label: 'German',
    endonym: 'Deutsch',
    names: ['german', 'deutsch', 'alemán', 'aleman', 'allemand', 'tedesco', 'alemão', 'alemao', 'de', 'ger'],
    instruction: 'Schreibe alles auf Deutsch, so natürlich wie ein muttersprachlicher Journalist.',
    stopwords: w('der die das und in den von zu mit sich des auf für ist im dem nicht ein eine als auch es an werden aus er hat dass sie nach wird bei einer um am sind noch wie einem über einen so zum war haben nur oder aber vor zur bis mehr durch man sein wurde sei alles auf beiträge wie ein die'),
    vagueWords: w('wichtig wichtige interessant interessante relevant relevante verschiedene diverse dinge sachen'),
    writingInstructionWords: w('schreibe schreiben stil ton knapp formell absatz absätze stichpunkte'),
    timeSpanPatterns: [/\b(letzte[nr]?|vergangene[nr]?)\s+(\d+\s+)?(stunden?|tage?n?|wochen?|monate?n?|jahre?n?)\b/iu, /\b\d+\s*(stunden|tage|wochen|monate)\b/iu, /\b(heute|gestern|diese woche|diesen monat)\b/iu],
    dropPhrase: 'Beiträge verwerfen, die',
  },
  fr: {
    code: 'fr',
    label: 'French',
    endonym: 'Français',
    names: ['french', 'français', 'francais', 'französisch', 'francés', 'frances', 'francese', 'fr', 'fra'],
    instruction: "Écris tout en français, avec le naturel d'un journaliste de langue maternelle.",
    stopwords: w("le la les de des du et en un une est que qui dans pour pas sur au avec se ne ce il elle son sa ses par plus où mais ou nous vous ils elles sont été était fait comme tout aux cette ces leur leurs entre aussi avoir être tous très sans sous d' l' qu' c' n' s' j' publications écris écarter"),
    vagueWords: w('important importants importante intéressant intéressants pertinent pertinents divers diverses choses'),
    writingInstructionWords: w('écris écrivez rédige style ton concis formel paragraphe paragraphes puces'),
    timeSpanPatterns: [/\b(derni(er|ère)s?)\s+(\d+\s+)?(heures?|jours?|semaines?|mois|ans?)\b/iu, /\b\d+\s*(heures?|jours?|semaines?|mois)\b/iu, /\b(aujourd'hui|hier|cette semaine|ce mois)\b/iu],
    dropPhrase: 'Écarter les publications qui',
  },
  it: {
    code: 'it',
    label: 'Italian',
    endonym: 'Italiano',
    names: ['italian', 'italiano', 'italienisch', 'italien', 'it', 'ita'],
    instruction: 'Scrivi tutto in italiano, con la naturalezza di un giornalista madrelingua.',
    stopwords: w('il lo la i gli le di del della dei delle e in un una che è per con non si da su al alla come più ma sono ha anche nel nella suo sua loro dal dalla tutto questo questa essere stato molto fra tra se quando già dove senza ancora scrivi tutto post prossimo misura ieri mentre'),
    vagueWords: w('importante importanti interessante interessanti rilevante rilevanti varie vari cose'),
    writingInstructionWords: w('scrivi scrivete stile tono conciso formale paragrafo paragrafi elenco'),
    timeSpanPatterns: [/\b(ultim[eoi])\s+(\d+\s+)?(ore|giorni|settimane|mesi|anni)\b/iu, /\b\d+\s*(ore|giorni|settimane|mesi)\b/iu, /\b(oggi|ieri|questa settimana|questo mese)\b/iu],
    dropPhrase: 'Scartare i post che',
  },
  pt: {
    code: 'pt',
    label: 'Portuguese',
    endonym: 'Português',
    names: ['portuguese', 'português', 'portugues', 'portugiesisch', 'portugais', 'portoghese', 'portugués', 'pt', 'por'],
    instruction: 'Escreva tudo em português, com a naturalidade de um jornalista nativo.',
    stopwords: w('o a os as de do da dos das e em um uma que é para com não por se na no ao mais como mas foi são seu sua ou ser quando muito há nos já está eu também só pelo pela até isso ela entre era depois sem mesmo aos ter seus quem nas me esse eles estão você tinha foram essa num nem suas meu às minha têm numa pelos elas havia seja qual será nós tenho lhe deles essas esses pelas este fosse dele publicações ontem preços próximo enquanto oposição'),
    vagueWords: w('importante importantes interessante interessantes relevante relevantes vários várias coisas diversos'),
    writingInstructionWords: w('escreva escreve redija estilo tom conciso formal parágrafo parágrafos tópicos'),
    timeSpanPatterns: [/\b(últim[oa]s?|passad[oa]s?)\s+(\d+\s+)?(horas?|dias?|semanas?|meses|anos?)\b/iu, /\b\d+\s*(horas?|dias?|semanas?|meses)\b/iu, /\b(hoje|ontem|esta semana|este mês)\b/iu],
    dropPhrase: 'Descartar publicações que',
  },
  pl: {
    code: 'pl',
    label: 'Polish',
    endonym: 'Polski',
    names: ['polish', 'polski', 'po polsku', 'polnisch', 'polaco', 'polonais', 'polacco', 'pl', 'pol'],
    instruction: 'Pisz wszystko po polsku, z naturalnością rodzimego dziennikarza.',
    stopwords: w('i w nie na z do to że się o jest jak po co ale tak za od przez dla czy ich już jego być tylko może jej ten tego tym przy lub jako te też który która które gdy podczas wszystko po pisz posty odrzucaj rząd ceny wczoraj opozycja'),
    vagueWords: w('ważne ważny interesujące interesujący istotne różne rzeczy wszelkie'),
    writingInstructionWords: w('pisz napisz styl ton zwięźle formalnie akapit akapity punktami'),
    timeSpanPatterns: [/\bostatni(e|ch|ego)?\s+(\d+\s+)?(godzin|dni|dzień|tygodni|tydzień|miesi[ąę]c|lat)/iu, /\b\d+\s*(godzin|dni|tygodni|miesi[ąę]c)/iu, /\b(dzisiaj|dziś|wczoraj|w tym tygodniu)\b/iu],
    dropPhrase: 'Odrzucaj posty, które',
  },
  nl: {
    code: 'nl',
    label: 'Dutch',
    endonym: 'Nederlands',
    names: ['dutch', 'nederlands', 'holländisch', 'holandés', 'neerlandais', 'olandese', 'nl', 'nld'],
    instruction: 'Schrijf alles in het Nederlands, met de natuurlijkheid van een Nederlandstalige journalist.',
    stopwords: w('de het een en van in is dat op te zijn met voor niet aan er ook als bij maar om uit door over ze zich naar dan nog wordt werd heeft hebben deze die dit zou kan wel meer worden tot al andere ons schrijf alles berichten weglaten die regering gisteren terwijl volgend de'),
    vagueWords: w('belangrijk belangrijke interessant interessante relevant relevante verschillende diverse dingen'),
    writingInstructionWords: w('schrijf schrijven stijl toon beknopt formeel alinea alinea\'s opsommingstekens'),
    timeSpanPatterns: [/\b(laatste|afgelopen|vorige)\s+(\d+\s+)?(uur|uren|dagen?|weken|weeks?|maanden?|jaar)\b/iu, /\b\d+\s*(uur|dagen|weken|maanden)\b/iu, /\b(vandaag|gisteren|deze week|deze maand)\b/iu],
    dropPhrase: 'Berichten weglaten die',
  },
  tr: {
    code: 'tr',
    label: 'Turkish',
    endonym: 'Türkçe',
    names: ['turkish', 'türkçe', 'turkce', 'türkisch', 'turco', 'turc', 'tr', 'tur'],
    instruction: 'Her şeyi Türkçe yaz, anadili Türkçe olan bir gazetecinin doğallığıyla.',
    stopwords: w('ve bir bu da de için ile ne ama gibi çok daha en olarak olan ise ki mi mı mu mü her şey şu o ben sen biz siz onlar kadar sonra önce göre ancak yaz anadili olan gönderileri ele dün ise bu'),
    vagueWords: w('önemli ilginç alakalı çeşitli çeşitli şeyler genel'),
    writingInstructionWords: w('yaz yazın üslup ton kısa resmi paragraf paragraflar maddeler'),
    timeSpanPatterns: [/\bson\s+(\d+\s+)?(saat|gün|hafta|ay|yıl)/iu, /\b\d+\s*(saat|gün|hafta|ay)\b/iu, /\b(bugün|dün|bu hafta|bu ay)\b/iu],
    dropPhrase: 'Şu gönderileri ele:',
  },
};

export const LANGUAGE_CODES = Object.keys(LANGUAGES) as LanguageCode[];

const tokens = (text: string): string[] =>
  text.toLowerCase().replace(/[’`]/g, "'").match(/[\p{L}]+'?/gu) ?? [];

const stopSets: Record<LanguageCode, Set<string>> = Object.fromEntries(
  LANGUAGE_CODES.map((c) => [c, new Set(LANGUAGES[c].stopwords.map((s) => s.toLowerCase()))]),
) as Record<LanguageCode, Set<string>>;

/** Letters that are Ukrainian-only versus Russian-only. */
const UK_LETTERS = /[іїєґ]/giu;
const RU_LETTERS = /[ыэёъ]/giu;

/**
 * Deterministic detector over the table's languages. Stopword counts decide among
 * Latin-script languages; Cyrillic text is told apart by letters. Unclear or
 * other-script text gives English, like the writer's fallback today.
 */
export function detectLanguage(input: string): LanguageCode {
  const text = input.replace(/https?:\/\/\S+|t\.me\/\S+|@\w+/gi, ' ');
  const lower = text.toLowerCase();
  let latin = 0;
  let cyr = 0;
  for (const ch of lower) {
    if (/[a-zÀ-ɏ]/.test(ch)) latin++;
    else if (/[Ѐ-ӿ]/.test(ch)) cyr++;
  }
  if (latin + cyr === 0) return 'en';
  if (cyr > latin) {
    const uk = (lower.match(UK_LETTERS) ?? []).length;
    const ru = (lower.match(RU_LETTERS) ?? []).length;
    if (uk > ru) return 'uk';
    if (ru > uk) return 'ru';
    const toks = tokens(text);
    const score = (c: LanguageCode) => toks.filter((t) => stopSets[c].has(t)).length;
    return score('uk') > score('ru') ? 'uk' : 'ru';
  }
  const toks = tokens(text);
  let best: LanguageCode = 'en';
  let bestScore = 0;
  for (const code of LANGUAGE_CODES) {
    if (code === 'ru' || code === 'uk') continue;
    const set = stopSets[code];
    const score = toks.reduce((n, t) => n + (set.has(t) ? 1 : 0), 0);
    if (score > bestScore) {
      best = code;
      bestScore = score;
    }
  }
  return best;
}

export type LanguageMatch =
  | { status: 'match'; code: LanguageCode }
  | { status: 'ambiguous'; codes: LanguageCode[] }
  | { status: 'unknown' };

const norm = (s: string): string =>
  ` ${s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}-]+/gu, ' ').trim()} `;

/** Turns a user's own answer into a language code, only when exactly one language is named. */
export function matchLanguageName(answer: string): LanguageMatch {
  const text = norm(answer);
  if (text.trim() === '') return { status: 'unknown' };
  const found: LanguageCode[] = [];
  for (const code of LANGUAGE_CODES) {
    const hit = LANGUAGES[code].names.some((name) => {
      const n = norm(name);
      // Two-letter codes only count when they are the whole answer.
      if (name.length <= 3) return text === n;
      return text.includes(n);
    });
    if (hit) found.push(code);
  }
  if (found.length === 1) return { status: 'match', code: found[0] };
  if (found.length === 0) return { status: 'unknown' };
  return { status: 'ambiguous', codes: found };
}
