import { describe, expect, it } from 'vitest';
import { checkQuotes, type WriterQuote } from '../src/server/pipeline/quotes.js';

/** Whether a quote of a digest needs a translation, and which language is named (#118). */

const TRANSLATED = { en: 'Said in other words.', uk: 'Сказано іншими словами.', bg: 'Казано с други думи.', fa: 'به بیان دیگر گفته شد.' };

/** What a digest in `language` shows for a quote of `post`; its own text is in that language too. */
async function shown(language: keyof typeof TRANSLATED, post: string, original: string, translation?: string) {
  const quote: WriterQuote = { type: 'quote', postId: 'p', text: original, translation };
  const doc = { title: 'T', subtitle: '', summary: TRANSLATED[language], themes: [], notable: [], sections: [{ id: 'a', heading: 'A', blocks: [quote] }] };
  const checked = await checkQuotes(doc, { posts: [{ key: 'p', text: post }], gistOnly: new Set(), language });
  const { text, original: behind, language: named } = checked.doc.sections[0]!.blocks[0] as { text: string; original?: string; language?: string };
  return { text, original: behind, language: named };
}

describe('the language of a quote', () => {
  const UK_POST = 'Рада прийняла постанову. Її підтримали 230 депутатів, і вона вже діє.';
  const RU_IN_UK = 'Він відповів російською: «Нам это не нужно, и так будет всегда». Її підтримали 230 депутатів, і вона вже діє.';
  const KURDISH = 'ئەمە دەنگی کرێکارانە';

  it('is that of the post where Cyrillic words don’t show it, not Russian', async () => {
    const quote = 'Рада прийняла постанову';
    expect(await shown('uk', UK_POST, quote, 'Рада ухвалила документ')).toEqual({ text: quote });
    expect(await shown('en', UK_POST, quote, TRANSLATED.en)).toEqual({ text: TRANSLATED.en, original: quote, language: 'Ukrainian' });
  });

  it('is Russian where the words show it, whatever the post is in', async () => {
    const quote = 'Нам это не нужно';
    expect(await shown('uk', RU_IN_UK, quote, TRANSLATED.uk)).toEqual({ text: TRANSLATED.uk, original: quote, language: 'Russian' });
  });

  it('is not that of a post in another script', async () => {
    const post = 'Портовые власти повысят тарифы, сообщили чиновники. 港口明天关闭';
    expect(await shown('en', post, '港口明天关闭', TRANSLATED.en)).toEqual({ text: TRANSLATED.en, original: '港口明天关闭' });
  });

  it('is not that of the post where the words show one that has no name here', async () => {
    const post = `مقامات بندر می‌گویند تعرفهٔ کانتینرها از ماه آینده بالا می‌رود و کارگران نگران هستند. ${KURDISH}`;
    expect(await shown('fa', post, KURDISH, TRANSLATED.fa)).toEqual({ text: TRANSLATED.fa, original: KURDISH });
  });

  it('is not named where it may be the digest’s own, which the code can’t tell', async () => {
    const post = 'Пристанището ще бъде затворено утре, съобщиха властите.';
    expect(await shown('bg', post, 'ще бъде затворено утре')).toEqual({ text: 'ще бъде затворено утре' });
    expect(await shown('bg', 'The harbour is closed and it will not open.', 'The harbour is closed', TRANSLATED.bg)).toMatchObject({ language: 'English' });
  });
});

describe('a translation', () => {
  const RU = 'Порт закрыт. 4 500';

  it('has words, or it is none', async () => {
    expect(await shown('en', RU, 'Порт закрыт', '—')).toEqual({ text: 'Порт закрыт', language: 'Russian' });
  });

  it('isn’t needed for a quote without words', async () => {
    expect(await shown('en', RU, '4 500', '4.5 thousand')).toEqual({ text: '4 500' });
  });
});
