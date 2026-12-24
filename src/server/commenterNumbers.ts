// Takes out the number behind a word for a commenter: "commenter 3" becomes "commenter" (#125). A model
// is told who wrote what under one post by such numbers. They mean nothing outside that post, so in a
// table, a filter or an answer they would put different people under one name.

/** Words for one who comments, with their endings, in the languages an answer can be written in and those of the sources. */
const WORDS = [
  'commenters?|comment[ao]tors?',
  'комментатор\\p{L}{0,4}|комментирующ\\p{L}{2,3}|коментатор\\p{L}{0,4}|дописувач\\p{L}{0,4}',
  'comentaristas?|comentador(?:[ae]?s?)|comentadeiras?',
  'kommentator\\p{L}{0,5}|kommentierende[rnms]?|kommentar(?:schreiber|verfasser)\\p{L}{0,5}',
  'commentateurs?|commentatrices?|commentator[ei]|commentatric[ei]|commentatoren|reageerders?',
  'komentator\\p{L}{0,4}|komentując\\p{L}{1,3}',
  'yorumcu\\p{L}{0,6}|yorum\\s+yapan\\p{L}{0,4}',
  '(?:کامنت|نظر|دیدگاه)[\\s\\u200c]?(?:گذار|دهنده|نویس)\\p{L}{0,4}',
  '(?:ال)?معل[ّ]?ق(?:ين|ون|ة)?',
].join('|');

/** What may stand between the word and its number. */
const SIGN = '(?:[#№]|(?:n[o°º]|nr|num|number|número|numero|numéro|nummer|numer|numara|номер|شماره|رقم)(?![\\p{L}\\p{N}])\\.?)';
const NUMBER = `${SIGN}?\\s*\\p{Nd}+(?![\\p{L}\\p{N}])`;
const AND = '(?:\\s*(?:,|&|\\+|/|-|–)\\s*|\\s+(?:and|or|и|или|та|і|або|y|o|et|ou|und|oder|e|i|lub|en|of|ve|veya|و|یا|أو)\\s*)';
const NUMBERS = `${NUMBER}(?:${AND}(?:${SIGN}\\s*)?\\p{Nd}+(?![\\p{L}\\p{N}]))*`;
/** "commenter 3", "commenter_3", "commenter (3)", "commenters 2 and 3", "Kommentator Nr. 3", "комментатору №3". */
const BEHIND = new RegExp(`(?<![\\p{L}\\p{N}])(${WORDS})(?:\\s*[([]\\s*${NUMBERS}\\s*[)\\]]|(?:\\s*|[_:-](?=\\S))${NUMBERS})`, 'giu');
const ORDINAL = "(?:st|nd|rd|th|º|ª|°|er|e|ème|\\s+numaralı|['’]?(?:inci|ıncı|uncu|üncü)|[-‑]?(?:й|го|му|м|я|ий))";
/** "the 3rd commenter", "3-й комментатор", "3. Kommentator"; "3 commenters" is a count and stays. */
const BEFORE = new RegExp(
  `(?<![\\p{L}\\p{N}.,])\\p{Nd}+(?:${ORDINAL}\\s+(?=(?:${WORDS})(?!\\p{L}))|\\.\\s*(?=(?:[ck]omm?entator(?:in)?|yorumcu)(?!\\p{L})))`,
  'giu',
);

/** Several commenters. With one number behind them that number is a count: "из комментаторов 5 против". */
const SEVERAL = new RegExp(
  `^(?:${[
    '[a-z]+s',
    '(?:[ck]omm?entator|reageerder)(?:en|innen|i)|commentatrici|kommentierenden?',
    '(?:комментатор|коментатор|дописувач)(?:[ыиі]|ов|[іи]в|ам|ами|ах)|комментирующи[ех]',
    'komentator(?:zy|ów|om|ami|ach)|komentujący(?:ch|m|mi)',
    'yorumcular\\p{L}*|yorum\\s+yapanlar\\p{L}*',
    '.*(?:گذاران|نویسان|گذارها|نویس‌?ها)|(?:ال)?معل[ّ]?ق(?:ين|ون)',
  ].join('|')})$`,
  'iu',
);
const ONE_NUMBER = /^\s+\p{Nd}+$/u;

export const withoutCommenterNumbers = (text: string): string =>
  text
    .replace(BEHIND, (all: string, word: string) => (SEVERAL.test(word) && ONE_NUMBER.test(all.slice(word.length)) ? all : word))
    .replace(BEFORE, '');
