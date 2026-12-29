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
  instructionSentence: string;
  stopwords: string[];
  vagueWords: string[];
  writingInstructionWords: string[];
  timeSpanPatterns: RegExp[];
  /** How a filter rule starts in this language. */
  dropPhrase: string;
}

// JS `\b` only knows ASCII letters, so patterns use « (word start) and » (word end),
// turned into Unicode-aware lookarounds here.
export const unicodeBounds = (source: string): string => source.replace(/«/g, '(?<![\\p{L}\\p{N}])').replace(/»/g, '(?![\\p{L}\\p{N}])');
const spans = (sources: string[]): RegExp[] => sources.map((src) => new RegExp(unicodeBounds(src), 'iu'));

const w = (s: string): string[] => s.split(/\s+/).filter(Boolean);

export const LANGUAGES: Record<LanguageCode, LanguageEntry> = {
  en: {
    code: 'en',
    label: 'English',
    endonym: 'English',
    names: ['english', 'английский', 'англійська', 'англійською', 'englisch', 'anglais', 'inglés', 'ingles', 'inglês', 'inglese', 'angielski', 'engels', 'ingilizce', 'en', 'eng', 'по-английски', 'английском'],
    instructionSentence: 'Write everything in English, with the naturalness of a native journalist.',
    stopwords: w('the and of to in is that for with on as are was by this from at be have it not will which their has been but its they were than into about also after more other said'),
    vagueWords: w('important interesting relevant significant notable various some things stuff etc generally verified verifiable unverified'),
    writingInstructionWords: w('write tone style concise formal casual voice bullet bullets paragraph paragraphs'),
    timeSpanPatterns: spans([String.raw`«(last|past|previous)\s+(\d+\s+)?(hours?|days?|weeks?|months?|years?)»`, String.raw`«\d+\s*(hours?|days?|weeks?|months?)»`, String.raw`«(today|this week|this month|yesterday)»`]),
    dropPhrase: 'Drop posts that',
  },
  ru: {
    code: 'ru',
    label: 'Russian',
    endonym: 'Русский',
    names: ['russian', 'русский', 'російська', 'російською', 'russisch', 'ruso', 'russe', 'russo', 'rosyjski', 'rusça', 'ruscha', 'ru', 'по-русски', 'русском'],
    instructionSentence: 'Пиши всё по-русски, с естественностью носителя языка, как журналист.',
    stopwords: w('и в не на что он с как это по но они к у из за от то все так его же для вы бы был было были при или уже если только после также которые этом'),
    vagueWords: w('важное важные интересное интересные разное всякое значимое релевантное прочее проверенный проверенные проверяемый непроверенный непроверенные'),
    writingInstructionWords: w('пиши пишите напиши стиль тон тоне коротко кратко формально абзац абзацы пунктами'),
    timeSpanPatterns: spans([String.raw`«(за\s+)?последн\p{L}*\s+(\d+\s+)?(час(?!т)|дн(?!ев)|сут|недел|месяц|год(?![ощ])|лет»)`, String.raw`«\d+\s*(час(?!т)|дн|недел|месяц)`, String.raw`«(сегодня|вчера|на этой неделе)»`]),
    dropPhrase: 'Исключать посты, которые',
  },
  uk: {
    code: 'uk',
    label: 'Ukrainian',
    endonym: 'Українська',
    names: ['ukrainian', 'українська', 'украинский', 'ukrainisch', 'ucraniano', 'ukrainien', 'ucraino', 'ukraiński', 'oekraïens', 'ukraynaca', 'uk', 'ua', 'українською', 'по-украински', 'украинском'],
    instructionSentence: 'Пиши все українською мовою, з природністю журналіста, для якого вона рідна.',
    stopwords: w('і в не на що він з як це по але вони до у із за від то все так його же для ви би був було були при або вже якщо тільки після також які цьому та є їх'),
    vagueWords: w('важливе важливі цікаве цікаві різне всяке значуще релевантне інше перевірений перевірені перевірюваний неперевірений неперевірені'),
    writingInstructionWords: w('пиши пишіть напиши стиль тон тоні коротко стисло формально абзац абзаци пунктами'),
    timeSpanPatterns: spans([String.raw`«(за\s+)?останн\p{L}*\s+(\d+\s+)?(годин(?!н)|дн|доб(а|и|у|і|ою)»|тижн|тижд|місяц|рок(?!ов)|рік)`, String.raw`«\d+\s*(годин|дн|тижн|місяц)`, String.raw`«(сьогодні|вчора|цього тижня)»`]),
    dropPhrase: 'Виключати дописи, які',
  },
  es: {
    code: 'es',
    label: 'Spanish',
    endonym: 'Español',
    names: ['spanish', 'español', 'espanol', 'castellano', 'испанский', 'іспанська', 'spanisch', 'espagnol', 'spagnolo', 'espanhol', 'hiszpański', 'spaans', 'ispanyolca', 'es', 'spa', 'по-испански', 'испанском', 'іспанською'],
    instructionSentence: 'Escribe todo en español, con la naturalidad de un periodista nativo.',
    stopwords: w('el la los las de del que y en un una es por con para su al lo como más pero sus le ya o fue este ha sí porque esta son entre cuando muy sin sobre también me hasta hay donde quien desde todo nos durante todos uno les ni contra otros ese eso ante ellos e esto mí antes algunos qué unos yo otro otras otra él tanto esa estos mucho quienes nada muchos cual poco ella estar estas algunas algo nosotros publicaciones'),
    vagueWords: w('importante importantes interesante interesantes relevante relevantes varios varias cosas diversos verificado verificada verificados verificadas verificable verificables'),
    writingInstructionWords: w('escribe escriba redacta estilo tono conciso formal párrafo párrafos viñetas'),
    timeSpanPatterns: spans([String.raw`«(últimos?|últimas?|pasad[oa]s?)\s+(\d+\s+)?(horas?|días?|semanas?|mes(es)?|años?)»`, String.raw`«(semana|mes|año)\s+pasad[oa]»`, String.raw`«\d+\s*(horas?|días?|semanas?|meses)»`, String.raw`«(hoy|ayer|esta semana|este mes)»`]),
    dropPhrase: 'Descartar publicaciones que',
  },
  de: {
    code: 'de',
    label: 'German',
    endonym: 'Deutsch',
    names: ['german', 'deutsch', 'немецкий', 'німецька', 'alemán', 'aleman', 'allemand', 'tedesco', 'alemão', 'alemao', 'niemiecki', 'duits', 'almanca', 'de', 'ger', 'по-немецки', 'немецком', 'німецькою'],
    instructionSentence: 'Schreibe alles auf Deutsch, so natürlich wie ein muttersprachlicher Journalist.',
    stopwords: w('der die das und in den von zu mit sich des auf für ist im dem nicht ein eine als auch es an werden aus er hat dass sie nach wird bei einer um am sind noch wie einem über einen so zum war haben nur oder aber vor zur bis mehr durch man sein wurde sei alles beiträge'),
    vagueWords: w('wichtig wichtige interessant interessante relevant relevante verschiedene diverse dinge sachen verifiziert verifizierbar unverifiziert überprüfbar'),
    writingInstructionWords: w('schreibe schreiben stil ton knapp formell absatz absätze stichpunkte'),
    timeSpanPatterns: spans([String.raw`«(letzte[nr]?|vergangene[nr]?)\s+(\d+\s+)?(stunden?|tage?n?|wochen?|monate?n?|jahre?n?)»`, String.raw`«\d+\s*(stunden|tage|wochen|monate)»`, String.raw`«(heute|gestern|diese woche|diesen monat)»`]),
    dropPhrase: 'Beiträge verwerfen, die',
  },
  fr: {
    code: 'fr',
    label: 'French',
    endonym: 'Français',
    names: ['french', 'français', 'francais', 'французский', 'французька', 'französisch', 'francés', 'frances', 'francese', 'francês', 'francuski', 'frans', 'fransızca', 'fr', 'fra', 'по-французски', 'французском', 'французькою'],
    instructionSentence: "Écris tout en français, avec le naturel d'un journaliste de langue maternelle.",
    stopwords: w("le la les de des du et en un une est que qui dans pour pas sur au avec se ne ce il elle son sa ses par plus où mais ou nous vous ils elles sont été était fait comme tout aux cette ces leur leurs entre aussi avoir être tous très sans sous d' l' qu' c' n' s' j'"),
    vagueWords: w('important importants importante intéressant intéressants pertinent pertinents divers diverses choses vérifié vérifiés vérifiable vérifiables'),
    writingInstructionWords: w('écris écrivez rédige style ton concis formel paragraphe paragraphes puces'),
    timeSpanPatterns: spans([String.raw`«(derni(er|ère)s?)\s+(\d+\s+)?(heures?|jours?|semaines?|mois|ans?|années?)»`, String.raw`«(semaine|mois|année)\s+derni(er|ère)»`, String.raw`«\d+\s*(heures?|jours?|semaines?|mois)»`, String.raw`«(aujourd'hui|hier|cette semaine|ce mois)»`]),
    dropPhrase: 'Écarter les publications qui',
  },
  it: {
    code: 'it',
    label: 'Italian',
    endonym: 'Italiano',
    names: ['italian', 'italiano', 'итальянский', 'італійська', 'italienisch', 'italien', 'włoski', 'italiaans', 'italyanca', 'it', 'ita', 'по-итальянски', 'итальянском', 'італійською'],
    instructionSentence: 'Scrivi tutto in italiano, con la naturalezza di un giornalista madrelingua.',
    stopwords: w('il lo la i gli le di del della dei delle e in un una che è per con non si da su al alla come più ma sono ha anche nel nella suo sua loro dal dalla tutto questo questa essere stato molto fra tra se quando già dove senza ancora mentre'),
    vagueWords: w('importante importanti interessante interessanti rilevante rilevanti varie vari cose verificato verificata verificati verificabile verificabili'),
    writingInstructionWords: w('scrivi scrivete stile tono conciso formale paragrafo paragrafi elenco'),
    timeSpanPatterns: spans([String.raw`«(ultim[aeoi])\s+(\d+\s+)?(ore|giorni|settimane|settimana|mesi|mese|anni|anno)»`, String.raw`«(settimana|mese|anno)\s+scors[oa]»`, String.raw`«\d+\s*(ore|giorni|settimane|mesi)»`, String.raw`«(oggi|ieri|questa settimana|questo mese)»`]),
    dropPhrase: 'Scartare i post che',
  },
  pt: {
    code: 'pt',
    label: 'Portuguese',
    endonym: 'Português',
    names: ['portuguese', 'português', 'portugues', 'португальский', 'португальська', 'portugiesisch', 'portugais', 'portoghese', 'portugués', 'portugalski', 'portugees', 'portekizce', 'pt', 'por', 'по-португальски', 'португальском', 'португальською'],
    instructionSentence: 'Escreva tudo em português, com a naturalidade de um jornalista nativo.',
    stopwords: w('o a os as de do da dos das e em um uma que é para com não por se na no ao mais como mas foi são seu sua ou ser quando muito há nos já está eu também só pelo pela até isso ela entre era depois sem mesmo aos ter seus quem nas me esse eles estão você tinha foram essa num nem suas meu às minha têm numa pelos elas havia seja qual será nós tenho lhe deles essas esses pelas este fosse dele enquanto publicações'),
    vagueWords: w('importante importantes interessante interessantes relevante relevantes vários várias coisas diversos verificado verificada verificados verificadas verificável verificáveis'),
    writingInstructionWords: w('escreva escreve redija estilo tom conciso formal parágrafo parágrafos tópicos'),
    timeSpanPatterns: spans([String.raw`«(últim[oa]s?|passad[oa]s?)\s+(\d+\s+)?(horas?|dias?|semanas?|m[eê]s(es)?|anos?)»`, String.raw`«(semana|mês|ano)\s+passad[oa]»`, String.raw`«\d+\s*(horas?|dias?|semanas?|meses)»`, String.raw`«(hoje|ontem|esta semana|este mês)»`]),
    dropPhrase: 'Descartar publicações que',
  },
  pl: {
    code: 'pl',
    label: 'Polish',
    endonym: 'Polski',
    names: ['polish', 'polski', 'po polsku', 'польский', 'польська', 'polnisch', 'polaco', 'polonais', 'polacco', 'pools', 'lehçe', 'pl', 'pol', 'по-польски', 'польском', 'польською'],
    instructionSentence: 'Pisz wszystko po polsku, z naturalnością rodzimego dziennikarza.',
    stopwords: w('i w nie na z do to że się o jest jak po co ale tak za od przez dla czy ich już jego być tylko może jej ten tego tym przy lub jako te też który która które gdy podczas wszystko posty odrzucaj'),
    vagueWords: w('ważne ważny interesujące interesujący istotne różne rzeczy wszelkie zweryfikowany zweryfikowane weryfikowalny niezweryfikowane'),
    writingInstructionWords: w('pisz napisz styl ton zwięźle formalnie akapit akapity punktami'),
    timeSpanPatterns: spans([String.raw`«ostatni(a|ą|e|ch|ego|ej|m)?\s+(\d+\s+)?(godzin|dni|dzień|dob[aęy]|tygodni|tydzień|miesi[ąę]c|lat|rok(u)?»)`, String.raw`«\d+\s*(godzin|dni|tygodni|miesi[ąę]c)`, String.raw`«(dzisiaj|dziś|wczoraj|w tym tygodniu)»`]),
    dropPhrase: 'Odrzucaj posty, które',
  },
  nl: {
    code: 'nl',
    label: 'Dutch',
    endonym: 'Nederlands',
    names: ['dutch', 'nederlands', 'нидерландский', 'голландский', 'нідерландська', 'голландська', 'holländisch', 'niederländisch', 'holandés', 'neerlandais', 'néerlandais', 'olandese', 'holenderski', 'felemenkçe', 'nl', 'nld', 'по-нидерландски', 'нидерландском', 'по-голландски', 'голландском', 'нідерландською', 'голландською'],
    instructionSentence: 'Schrijf alles in het Nederlands, met de natuurlijkheid van een Nederlandstalige journalist.',
    stopwords: w('de het een en van in is dat op te zijn met voor niet aan er ook als bij maar om uit door over ze zich naar dan nog wordt werd heeft hebben deze die dit zou kan wel meer worden tot al andere ons alles terwijl berichten weglaten'),
    vagueWords: w('belangrijk belangrijke interessant interessante relevant relevante verschillende diverse dingen geverifieerd verifieerbaar onverifieerbaar'),
    writingInstructionWords: w('schrijf schrijven stijl toon beknopt formeel alinea alinea\'s opsommingstekens'),
    timeSpanPatterns: spans([String.raw`«(laatste|afgelopen|vorige)\s+(\d+\s+)?(uur|uren|dagen?|weken|weeks?|maanden?|jaar)»`, String.raw`«\d+\s*(uur|dagen|weken|maanden)»`, String.raw`«(vandaag|gisteren|deze week|deze maand)»`]),
    dropPhrase: 'Berichten weglaten die',
  },
  tr: {
    code: 'tr',
    label: 'Turkish',
    endonym: 'Türkçe',
    names: ['turkish', 'türkçe', 'turkce', 'турецкий', 'турецька', 'türkisch', 'turco', 'turc', 'turecki', 'turks', 'tr', 'tur', 'по-турецки', 'турецком', 'турецькою'],
    instructionSentence: 'Her şeyi Türkçe yaz, anadili Türkçe olan bir gazetecinin doğallığıyla.',
    stopwords: w('ve bir bu da de için ile ne ama gibi çok daha en olarak olan ise ki mi mı mu mü her şey şu o ben sen biz siz onlar kadar sonra önce göre ancak gönderileri ele'),
    vagueWords: w('önemli ilginç alakalı çeşitli şeyler genel doğrulanmış doğrulanabilir doğrulanmamış'),
    writingInstructionWords: w('yaz yazın üslup ton kısa resmi paragraf paragraflar maddeler'),
    timeSpanPatterns: spans([String.raw`«son\s+(\d+\s+)?(saat|gün|hafta|ay|yıl)`, String.raw`«\d+\s*(saat|gün|hafta|ay)»`, String.raw`«(bugün|dün|bu hafta|bu ay)»`]),
    dropPhrase: 'Şu gönderileri ele:',
  },
};

export const LANGUAGE_CODES = Object.keys(LANGUAGES) as LanguageCode[];

/** True when `value` is one of the table's language codes. */
export const isLanguageCode = (value: string): value is LanguageCode => Object.hasOwn(LANGUAGES, value);

/** The model's language instruction: the table's sentence, or a generic one for a stored value outside the table. */
export const instructionSentenceFor = (language: string): string =>
  isLanguageCode(language) ? LANGUAGES[language].instructionSentence : `Write every string in ${language}.`;

const tokens = (text: string): string[] =>
  text.toLowerCase().replace(/[’`]/g, "'").match(/[\p{L}]+'?/gu) ?? [];

// The table's stopwords are function words, plus a few words of each entry's own drop phrase
// (publicaciones, publicações, berichten, ...) so that short filter rules are recognised too.
const stopSets: Record<LanguageCode, Set<string>> = Object.fromEntries(
  LANGUAGE_CODES.map((c) => [c, new Set(LANGUAGES[c].stopwords.map((s) => s.toLowerCase()))]),
) as Record<LanguageCode, Set<string>>;

/** Letters that are Ukrainian-only versus Russian-only. */
const UK_LETTERS = /[іїєґ]/giu;
const RU_LETTERS = /[ыэёъ]/giu;

/**
 * Deterministic detector over the table's languages. Latin-script text goes to the
 * language with a clear stopword lead (two hits and strictly more than any other);
 * unclear Latin text gives English. Cyrillic text is told apart by letters, and
 * unclear Cyrillic gives Russian, never English, like the writer's fallback today.
 * Other scripts give English.
 */
export function detectLanguage(input: string): LanguageCode {
  return detectConfidently(input) ?? 'en';
}

/**
 * Like `detectLanguage`, but null where the detector has no clear lead (unclear Latin text, or a
 * script outside the table) instead of falling back to English. The brief check reads only
 * confident detections; the writer's auto language keeps the fallback.
 */
export function detectConfidently(input: string): LanguageCode | null {
  const text = input.replace(/https?:\/\/\S+|t\.me\/\S+|@\w+/gi, ' ');
  const lower = text.toLowerCase();
  let latin = 0;
  let cyr = 0;
  for (const ch of lower) {
    if (/[a-zÀ-ɏ]/.test(ch)) latin++;
    else if (/[Ѐ-ӿ]/.test(ch)) cyr++;
  }
  if (latin + cyr === 0) return null;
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
  let runnerUp = 0;
  for (const code of LANGUAGE_CODES) {
    if (code === 'ru' || code === 'uk') continue;
    const set = stopSets[code];
    const score = toks.reduce((n, t) => n + (set.has(t) ? 1 : 0), 0);
    if (score > bestScore) {
      runnerUp = bestScore;
      best = code;
      bestScore = score;
    } else if (score > runnerUp) {
      runnerUp = score;
    }
  }
  // A language wins only with a clear lead: at least two stopword hits, strictly more than any other.
  return bestScore >= 2 && bestScore > runnerUp ? best : null;
}

export type LanguageMatch =
  | { status: 'match'; code: LanguageCode }
  | { status: 'ambiguous'; codes: LanguageCode[] }
  | { status: 'unknown' };

const norm = (s: string): string =>
  ` ${s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;

/** Turns a user's own answer into a language code, only when exactly one language is named. */
export function matchLanguageName(answer: string): LanguageMatch {
  const text = norm(answer);
  if (text.trim() === '') return { status: 'unknown' };
  const found: LanguageCode[] = [];
  for (const code of LANGUAGE_CODES) {
    const hit = LANGUAGES[code].names.some((name) => {
      const n = norm(name);
      // Codes (up to three letters) only count when they are the whole answer.
      if (name.length <= 3) return text === n;
      return text.includes(n);
    });
    if (hit) found.push(code);
  }
  const [first, ...others] = found;
  if (!first) return { status: 'unknown' };
  if (others.length === 0) return { status: 'match', code: first };
  return { status: 'ambiguous', codes: found };
}
