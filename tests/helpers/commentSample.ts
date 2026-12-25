/**
 * An invented sample of the form of the measurement of comments (#124): 3 posts, then comments, half
 * Russian under one post and half Persian under two. The marks in brackets are what the fake models
 * answer by (tests/helpers/fakeGateway.ts). Every text with words holds its number, so no two of those are the same.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { ChatReply, ChatRequest } from './fakeGateway.js';
import { stanceIn } from './fakeGateway.js';

/** A config of its own in `dir`, and the app's database there: without it the command would open the one of this checkout. */
export function configIn(dir: string): { database: string } {
  const database = path.join(dir, 'app.sqlite');
  process.env.CONFIG_PATH = path.join(dir, 'config.yaml');
  fs.writeFileSync(process.env.CONFIG_PATH, JSON.stringify({ storage: { dbPath: database } }));
  return { database };
}

export const POSTS = [
  { post: 'ru-one', lang: 'ru', date: '2030-01-01', text: 'Городская пекарня открывает вторую печь' },
  { post: 'fa-one', lang: 'fa', date: '2030-01-02', text: 'نانوایی محله تنور تازه ساخت' },
  { post: 'fa-two', lang: 'fa', date: '2030-01-03', text: 'بازار گلدان' },
];

const RU = ['Замечательная затея, поддерживаю полностью [support]', 'Полная ерунда, деньги впустую [oppose]', 'Вроде неплохо, однако дорого [mixed]', 'Кто-нибудь видел моего кота?', 'Только дураки такое покупают [oppose] [hateful]', '🔥🔥'];
const FA = ['خیلی خوب است موافقم [support]', 'اصلا فایده ندارد [oppose]', 'خوبه ولی گران است [mixed]', 'کسی دوچرخه من را دیده؟', 'فقط نادان‌ها می‌خرند [oppose] [hateful]', '👏'];

export interface SampleComment {
  lang: 'ru' | 'fa';
  n: number;
  post: string;
  answers: number | null;
  date: string;
  reactions: number;
  text: string;
}

export function comments(perLanguage = 30): SampleComment[] {
  const of = (lang: 'ru' | 'fa', first: number): SampleComment[] =>
    Array.from({ length: perLanguage }, (_, i) => {
      const n = first + i;
      const post = lang === 'ru' ? 'ru-one' : i < perLanguage / 2 ? 'fa-one' : 'fa-two';
      const pool = lang === 'ru' ? RU : FA;
      // Every third one answers the comment two before it, which is under the same post.
      const answers = i % 3 === 2 && !(lang === 'fa' && Math.abs(i - perLanguage / 2) < 2) ? n - 2 : null;
      return { lang, n, post, answers, date: `2030-01-04T10:${String(i).padStart(2, '0')}`, reactions: i % 4, text: /\p{L}/u.test(pool[i % pool.length]!) ? `${pool[i % pool.length]} ${n}` : pool[i % pool.length]! };
    });
  return [...of('ru', 1), ...of('fa', perLanguage + 1)];
}

export const sampleFile = (lines: object[] = [...POSTS, ...comments()]): string => lines.map((l) => JSON.stringify(l)).join('\n') + '\n';

/** A strong model that goes by the marks, and differs from Jev about "[mixed]": it says support. */
export function strongModel({ user }: ChatRequest): ChatReply {
  const { comments: asked } = JSON.parse(user) as { comments: { id: string; text: string }[] };
  const answers = Object.fromEntries(
    asked.map((c) => {
      const stance = stanceIn(c.text);
      return [c.id, { stance: stance === 'mixed' ? 'support' : stance, hostile: c.text.includes('[hateful]') }];
    }),
  );
  return { content: JSON.stringify(answers) };
}
