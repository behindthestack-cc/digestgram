// What the method note of an analysis that read comments (#126) says about them: which ones they
// were, what the comment set was fetched with, whose work is what and what is said of people.

import { commentSettingsOf } from '../db/comments.js';
import { allThereAre, commentsSentence, COMMENTS_DELETED, hasShares, howChosen, sidesSentence } from '../../shared/analysisWords.js';
import type { WrittenAnswer } from '../../shared/answers.js';
import { SHARE_IS_A_HINT } from '../../shared/commentReliability.js';
import type { AnalysisComments } from '../../shared/questions.js';
import type { Block } from './doc.js';
import { at, percent } from './note.js';

export const HOW_COMMENTS_WERE_READ =
  'The readers were given each comment with its post and the comment it answers; where that one wasn’t fetched, neither they nor Jev had it. A quote from a comment was looked for in that comment.';

const SIDE_OF_THE_WHOLE = 'Jev, not a reader, gave each side, and to the whole comment, not to one argument in it.';

const COUNTED_BY_THE_APP = 'Behind a statement of the answer, the numbers of posts, comments and commenters are counted by the app; the statement itself is a model’s.';

const PEOPLE =
  'A commenter is an account that wrote a comment. The channel itself, anonymous admins and bots are told apart and are no commenters. The same person can write under two posts: these files don’t say when, and add nobody up over posts. They give no commenter a number.';

const SAID_IN = 'In findings.csv, “said in” is “a comment, not known which” where the reader named a comment it wasn’t given.';

/** When the set was fetched and by which limits it counts, which go with the set when it is deleted. */
function setSentence(c: AnalysisComments): string {
  const settings = commentSettingsOf(c.setId);
  // Where not all were read, the sentence about them has said how they were chosen.
  const chosen = allThereAre(c) ? `: ${howChosen(c)}${c.posts === 'all' ? ', from every kept post' : ''}` : '';
  const limits = settings
    ? ` In it, a stance with a confidence under ${percent(settings.sureFrom)} counts as unsure, and a comment counts as hostile from ${percent(settings.hostileFrom)} on.`
    : '';
  return `The comment set was fetched on ${at(c.fetchedAt)}${chosen}.${limits}`;
}

/** The sides of the comments that were read; nothing where none was read or no side was recorded. */
function sidesText({ sides, read }: AnalysisComments): string | null {
  if (!sides || read === 0) return null;
  const judged = sides.none < read;
  return [sidesSentence(sides, read), ...(hasShares(sides) ? [SHARE_IS_A_HINT] : []), ...(judged ? [SIDE_OF_THE_WHOLE] : [])].join(' ');
}

export function commentBlocks(c: AnalysisComments, answer: WrittenAnswer | null): Block[] {
  const sides = sidesText(c);
  const countedBeside = answer?.sections.some((section) => section.statements.some((s) => s.said));
  return [
    { p: `${commentsSentence(c)}${c.deleted ? ` ${COMMENTS_DELETED}` : ''}` },
    { p: setSentence(c) },
    ...(sides ? [{ p: sides }] : []),
    { p: PEOPLE },
    { p: [...(countedBeside ? [COUNTED_BY_THE_APP] : []), SAID_IN].join(' ') },
  ];
}
