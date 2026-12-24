/** The sentence on the page of a comment set about how far Jev's judgement was tried (#124): its three wordings. */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { COMMENTS_WORDING } from '../src/server/comments/question.js';
import { CommentSetPage } from '../src/client/pages/Comments.js';
import { languagesOfComments, reliabilitySentence, type CommentMeasurement, type Measurement } from '../src/shared/commentReliability.js';
import measurement from '../src/shared/commentMeasurement.json' with { type: 'json' };
import type { CommentSetView } from '../src/shared/comments.js';
import { reactionOf } from '../src/shared/commentNumbers.js';

const asked = { wording: COMMENTS_WORDING, jevModel: 'test/jev' };
const agreement = (agree: number, kappa: number | null = 0.8) => ({ of: 100, agree, kappa });
const measured = (over: Partial<CommentMeasurement['languages'][string]> = {}): CommentMeasurement => {
  const language = { comments: 100, posts: 1, channels: 1, stance: agreement(90), hostile: agreement(95) };
  return { measured: true, ...asked, judgeModel: 'test/judge', sample: 200, comments: 186, posts: 3, languages: { fa: { ...language, posts: 2, ...over }, ru: language } };
};
const NOT = 'How well Jev judges comments in Russian has not been measured.';
const TRIED = 'How well Jev judges comments in Persian was only tried on a small sample: 200 comments under three posts of two channels in Persian and Russian. ' +
  'For and against can be mixed up, above all under short or ironic posts, so a share is a hint to read the comments and not a result.';

describe('the sentence about how far the judgement was tried', () => {
  it('says that it was not measured, for a measurement that didn’t run or was of another wording or model', () => {
    expect(reliabilitySentence(['ru'], { measured: false }, asked)).toBe(NOT);
    expect(reliabilitySentence(['ru'], measured(), { ...asked, wording: COMMENTS_WORDING + 1 })).toBe(NOT);
    expect(reliabilitySentence(['ru'], measured(), { ...asked, jevModel: 'another' })).toBe(NOT);
  });

  it('says on how little it was tried, and that the side is the weak point', () => {
    expect(reliabilitySentence(['fa'], measured(), asked)).toBe(TRIED);
  });

  it('says it more strongly where the two disagreed often, about stance and hostility each on its own', () => {
    const say = (over: Parameters<typeof measured>[0]) => reliabilitySentence(['fa'], measured(over), asked)!.slice(TRIED.length);
    const stance = ' In it, a second, stronger model often disagreed with Jev about the stance of Persian comments, so read these numbers with care.';
    expect(say({ stance: agreement(69) })).toBe(stance);
    expect(say({ stance: agreement(90, 0.39) })).toBe(stance);
    expect(say({ stance: agreement(70, 0.4) })).toBe('');
    expect(say({ hostile: agreement(60) })).toContain('about which Persian comments are hostile');
    expect(say({ stance: agreement(60), hostile: agreement(60) })).toContain('about the stance of Persian comments and about which Persian comments are hostile');
    // Another language's low agreement says nothing about these comments.
    expect(reliabilitySentence(['ru'], measured({ stance: agreement(10) }), asked)).not.toContain('disagreed');
  });

  it('is for comments in Persian and Russian only, told by their letters', () => {
    expect(languagesOfComments(['Great idea, I am all for it', 'Und das ist gut so'])).toEqual([]);
    expect(languagesOfComments(['خیلی خوب است', 'چه عالی', 'Да, это хорошая затея', '🔥'])).toEqual(['fa', 'ru']);
    expect(languagesOfComments(['هذا جيد جدا ولكنه غالي'])).toEqual([]);
    expect(reliabilitySentence([], measured(), asked)).toBeNull();
    // Beside comments in another language of the same letters, and not for those alone.
    const ukrainian = ['Це дуже гарна ідея, її треба підтримати', 'Так, добре', 'Ні, їм байдуже'];
    const arabic = ['هذا جيد جدا ولكنه غالي', 'هذه فكرة جيدة إلى حد كبير'];
    expect(languagesOfComments([...ukrainian, ...arabic])).toEqual([]);
    expect(languagesOfComments([...ukrainian, ...arabic, 'Мы это уже видели', 'چه خوب'])).toEqual(['fa', 'ru']);
    // Of a large set only some texts are read, spread over all of them.
    const large = Array.from({ length: 5000 }, (_, i) => (i >= 3000 && i < 3100 ? 'خیلی خوب است چه عالی' : 'Да, это хорошая затея'));
    expect(languagesOfComments(large)).toEqual(['fa', 'ru']);
  });

  it('ships with the numbers of the run, for the wording and the model the app asks now', () => {
    const said = reliabilitySentence(['fa', 'ru'], measurement as Measurement, { wording: COMMENTS_WORDING, jevModel: 'typesafe/jev-1.16' });
    expect(said).toBe(
      'How well Jev judges comments in Persian and Russian was only tried on a small sample: 200 comments under three posts of two channels. ' +
        'For and against can be mixed up, above all under short or ironic posts, so a share is a hint to read the comments and not a result.',
    );
  });

  it('stands on the page of a set once, and only with numbers to read', () => {
    const view = (judged: number): CommentSetView => {
      const reaction = { ...reactionOf([], { postHasText: true, hostileFrom: 0.5, sureFrom: 0.6 }), comments: judged, judged, support: judged };
      const post = (postId: number) => ({ postId, msgId: postId, channelId: '1', whole: true, pool: null, fewAccounts: null, channelTitle: 'C', username: null, date: 0, excerpt: 'Post', url: 'u', state: 'read' as const, why: null, hasText: true, read: judged, total: judged, reaction });
      return {
        id: 's', runId: null, createdAt: '2030-01-01T00:00:00Z', status: 'finished', comments: judged * 2, postsWithComments: 2, exist: judged * 2, existOpen: false, extraRequests: 0, fewAccounts: null,
        settings: { version: 1, choose: 'newest', posts: 'all', most: null, marked: null, perPost: 100, total: 1000, hostileFrom: 0.5, sureFrom: 0.6 },
        selectionId: 'x', projectId: 'p', run: null, judgedBy: null, posts: [post(1), post(2)], reliability: NOT,
      };
    };
    const page = (judged: number) => renderToStaticMarkup(<CommentSetPage set={view(judged)} />);
    expect(page(3).split('has not been measured')).toHaveLength(2);
    expect(page(0)).not.toContain('has not been measured');
  });
});
