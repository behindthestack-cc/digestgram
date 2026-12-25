// What the method note of an analysis that read comments (#126) says besides the numbers: what the
// comment set was fetched with, what was counted as a commenter and whose work is what.

import { commentSettingsOf } from '../db/comments.js';
import { allThereAre, howChosen } from '../../shared/analysisWords.js';
import type { AnalysisComments } from '../../shared/questions.js';
import type { Block } from './doc.js';
import { at } from './note.js';

export const SIDE_OF_THE_WHOLE = 'A side is Jev’s judgement of the whole comment, not the reader’s and not of one argument in it.';

export const COMMENT_STATEMENT_LINES =
  'The line beneath a statement, with its numbers of comments, posts and commenters, is counted by the app; the sentence above it is a model’s.';

const PEOPLE =
  'A commenter is an account that wrote a comment; the channel itself, anonymous admins and bots are told apart and are no commenters. The same person can write under two posts: the app doesn’t say when, and never adds people up over posts. No file here holds a number of a commenter.';

const percent = (limit: number) => `${Math.round(limit * 100)} %`;

export function commentSettingsBlocks(c: AnalysisComments): Block[] {
  // Gone with the set where it was deleted.
  const settings = commentSettingsOf(c.setId);
  // Where not all were read, the sentence about them has said how they were chosen.
  const chosen = allThereAre(c) ? `: ${howChosen(c)}${c.posts === 'all' ? ', from every kept post' : ''}` : '';
  const limits = settings
    ? ` In it, a stance with a confidence under ${percent(settings.sureFrom)} counts as unsure, and a comment counts as hostile from ${percent(settings.hostileFrom)} on.`
    : '';
  return [
    { p: `The comment set was fetched on ${at(c.fetchedAt)}${chosen}.${limits}` },
    { p: 'A comment is read with its post and the comment it answers. Where that comment wasn’t read, it is judged without it.' },
    { p: PEOPLE },
    { p: 'In findings.csv, “said in” is post or comment, or “a comment, not known which” where the reader named a comment it wasn’t given.' },
  ];
}
