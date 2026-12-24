import { describe, expect, it } from 'vitest';
import { withoutCommenterNumbers } from '../src/server/commenterNumbers.js';

/** A commenter's number counts under one post only, so no text of a model may carry it on (#125). */

describe('the number of a commenter in a text of a model', () => {
  it.each([
    ['Commenter 2 is right', 'Commenter is right'],
    ['agrees with commenter #1.', 'agrees with commenter.'],
    ['commenter_3', 'commenter'],
    ['commenter-3 disagrees', 'commenter disagrees'],
    ['the wall (commenter 3)', 'the wall (commenter)'],
    ['the wall, says commenter (3)', 'the wall, says commenter'],
    ['commenters 2 and 3 agree', 'commenters agree'],
    ['Commenters 1, 2 and 3', 'Commenters'],
    ['the 3rd commenter', 'the commenter'],
    ['комментатор 4', 'комментатор'],
    ['ответ комментатору №3', 'ответ комментатору'],
    ['комментаторы 2 и 3', 'комментаторы'],
    ['3-й комментатор', 'комментатор'],
    ['коментаторка 12', 'коментаторка'],
    ['Kommentator Nr. 3 widerspricht', 'Kommentator widerspricht'],
    ['Kommentatorin 3', 'Kommentatorin'],
    ['el comentarista número 3', 'el comentarista'],
    ['le commentateur n° 3', 'le commentateur'],
    ['il commentatore 3', 'il commentatore'],
    ['o comentador 3', 'o comentador'],
    ['komentatora 3', 'komentatora'],
    ['de reageerders 3 en 4', 'de reageerders'],
    ['yorumcu 3', 'yorumcu'],
    ['der 3. Kommentator', 'der Kommentator'],
    ['3 numaralı yorumcu', 'yorumcu'],
    ['کامنت‌گذار ۳', 'کامنت‌گذار'],
    ['نظر دهنده شماره ۳', 'نظر دهنده'],
    ['المعلق رقم ٣', 'المعلق'],
  ])('%s', (said, kept) => expect(withoutCommenterNumbers(said)).toBe(kept));

  it.each(['3 commenters agree', '12 комментаторов', 'comment 3 of the plan', 'Pier 3', 'the commenter paid 300 euros', 'a commentary, 2 pages', 'commenters, 40% of them', 'a commenter: 3 boats were lost', 'one commenter – 3 boats', 'closed until May 3. Commenters disagree'])(
    'leaves alone: %s',
    (said) => expect(withoutCommenterNumbers(said)).toBe(said),
  );

  it.each(['Of the commenters 5 are against', 'Из комментаторов 5 против', 'Среди комментирующих 12 за', 'Von den Kommentatoren 4 dagegen', 'Yorumcuların 5 kadarı karşı', 'از کامنت‌گذاران ۵ نفر مخالف‌اند', 'من المعلقين ٥ ضد المنشور'])(
    'leaves a count behind several commenters: %s',
    (said) => expect(withoutCommenterNumbers(said)).toBe(said),
  );
});
