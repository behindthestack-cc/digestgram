// The sentences about an analysis that its page and the method note of its export both say.

import { ANSWER_FAILED, type CommentsSaid, type FindingGroup, type Statement, type WrittenAnswer } from './answers.js';
import type { AnalysisComments, AnalysisView, CommentAuthor, FindingView } from './questions.js';
import type { CommentWay } from './comments.js';
import { formatNumber, usdRange } from './format.js';
import { countWords } from './words.js';
import { sideParts, type Side, type SideCounts } from './commentSide.js';
import type { ResultKind } from './madeFrom.js';

/**
 * With comments a post read in part isn't counted as read and can still have given findings, so those
 * that gave some are told of all the posts that were asked about.
 */
function cutGaveWords({ posts, postsRead, postsWithFindings, findings }: AnalysisView): string {
  const one = posts === 1;
  const gave = one ? 'The 1 post' : `${formatNumber(postsWithFindings)} of the ${countWords(posts, 'post')}`;
  const full = one ? 'it wasn’t read in full' : postsRead === 0 ? 'none was read in full' : `${formatNumber(postsRead)} ${postsRead === 1 ? 'was' : 'were'} read in full`;
  return `${gave} gave findings, in ${one ? 'its' : 'their'} own text or in a comment (${countWords(findings, 'finding')}); ${full}.`;
}

/** How many posts were read and how many gave findings. */
export function countSentence(a: AnalysisView): string {
  const read = a.postsRead === a.posts;
  const comments = a.comments !== undefined;
  const of = a.comments?.onlyOf;
  const posts = countWords(a.posts, 'post');
  // Of cited posts, the line about them has said how many.
  const all =
    of !== undefined
      ? a.only
        ? a.posts === 1 ? 'The 1 cited post with fetched comments was read.' : `All ${formatNumber(a.posts)} cited posts with fetched comments were read.`
        : `${a.posts === 1 ? 'The 1 post' : `All ${posts}`} with fetched comments ${a.posts === 1 ? 'was' : 'were'} read, of ${formatNumber(of)} the selection kept.`
      : a.only
        ? a.posts === 1 ? 'The cited post was read.' : 'All the cited posts were read.'
        : a.posts === 1 ? 'The 1 post the selection kept was read.' : `All ${posts} the selection kept were read.`;
  // Of one post, “1 of them” stays where a question read every post: those files are to stay as they were.
  const gave =
    a.postsRead !== 1
      ? `${formatNumber(a.postsWithFindings)} of ${read ? 'them' : `the ${formatNumber(a.postsRead)} posts read`}`
      : !read ? 'The 1 post read' : of === undefined ? '1 of them' : 'It';
  // Where the answer says that nothing was found, this doesn't say it again.
  const found =
    a.findings === 0 && a.answer
      ? ''
      : a.findings === 0
        ? a.status === 'running'
          ? 'Nothing found yet.'
          : read
            ? `Nothing about this question was found in them${comments ? ' or their comments' : ''}.`
            : a.postsRead > 0
              ? `Nothing about this question was found in the ${countWords(a.postsRead, 'post')} that ${a.postsRead === 1 ? 'was' : 'were'} read${comments ? ', or in their comments' : ''}.`
              : ''
        : a.postsWithFindings === 0
          ? `${countWords(a.findings, 'finding')}, but none from a post the reader was given.`
          : comments && !read
            ? cutGaveWords(a)
            : `${gave} gave findings${comments ? ', in their own text or in a comment' : ''} (${countWords(a.findings, 'finding')}).`;
  if (read) return `${all} ${found}`.trim();
  // What was read is only a part of those asked about. Of cited posts, the line about them says it.
  return of === undefined || a.only ? found : `${found} Asked of only the ${posts} with fetched comments, of ${formatNumber(of)} the selection kept.`.trim();
}

export const AUTHOR_WORDS: Record<CommentAuthor, string> = { commenter: 'a commenter', channel: 'the channel', admin: 'an admin', bot: 'a bot' };

/** What a finding of a comment is, by the kind of its author where that is no ordinary commenter: no number stands in a table or a file. */
const commentByWords = ({ by }: NonNullable<FindingView['comment']>): string => (by ? (by === 'commenter' ? 'Comment' : `Comment by ${AUTHOR_WORDS[by]}`) : 'A deleted comment');

/** Whose words a finding of an analysis that read comments is, before the name of the post’s channel. */
export const saidInWords = ({ comment, reason }: Pick<FindingView, 'comment' | 'reason'>): string =>
  comment ? `${commentByWords(comment)} under a post of ` : reason === 'no_such_comment' ? 'Unknown comment under a post of ' : 'Post of ';

export const WAY_WORDS: Record<CommentWay, string> = {
  spread: 'spread from the first to the last under each post',
  newest: 'the newest ones',
  most: 'those with the most reactions or replies',
};

const FETCHED_WORDS = { all: '', most: 'only from the posts with the most comments, ', marked: 'only from marked posts, ' } as const;

/** Whether every comment the posts have is among those read, the wordless ones apart. */
export const allThereAre = (c: AnalysisComments): boolean => !c.existOpen && c.chosen === c.read && c.read + c.withoutWords === c.exist;

/** The settings a set was chosen with, as one phrase. */
export const howChosen = (c: AnalysisComments): string => {
  const share = c.share === null ? '' : `, ${c.share}% of a post’s comments`;
  return `${FETCHED_WORDS[c.posts]}${WAY_WORDS[c.way]}${share}, at most ${formatNumber(c.perPost)} a post and ${formatNumber(c.total)} in all`;
};

/** Which comments were read: how many, under how many posts, of how many, and how they were chosen. */
export function commentsSentence(c: AnalysisComments): string {
  const missing = c.chosen - c.read;
  // Where all are here, how they were chosen says nothing.
  if (allThereAre(c)) {
    return `Comments read too: ${formatNumber(c.read)} under ${countWords(c.postsWithComments, 'post')}, all that these posts have${c.withoutWords > 0 ? ` but for ${formatNumber(c.withoutWords)} without words` : ''}.`;
  }
  const read = c.read === 0 ? 'none,' : `${formatNumber(c.read)} under ${countWords(c.postsWithComments, 'post')},`;
  return [
    `Comments read too: ${read} of ${c.existOpen ? 'at least ' : ''}${formatNumber(c.exist)} that these posts have:`,
    `${howChosen(c)}.`,
    missing > 0 ? `${formatNumber(missing)}${c.read > 0 ? ' more' : ''} ${missing === 1 ? 'was' : 'were'} chosen and not read.` : '',
    c.withoutWords > 0 ? `${formatNumber(c.withoutWords)} more ${c.withoutWords === 1 ? 'has' : 'have'} no words and ${c.withoutWords === 1 ? 'wasn’t' : 'weren’t'} asked about.` : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/** Why two things can't be done once the comments are gone (#125): the server refuses with these words, and the page says them beforehand. */
export const MISSING_PARTS_GONE = 'The comments of this analysis were deleted, so its missing parts can’t be read. Ask the question again.';
export const NOT_COUNTABLE = 'The comments were deleted, so those who wrote them can’t be counted and the answer can’t be written anew.';

export const COMMENTS_DELETED = 'The comments were deleted. The quotes stay; what stood around them is gone.';

/** Said under the posts that weren't read, once the job has ended. */
export const UNREAD_CONSEQUENCE = 'Neither the answer nor the table has anything from them.';

/** Which posts weren't read and why; null when all were. While it runs, only the parts that failed. */
export function unreadOf(a: AnalysisView): { title: string; reasons: [why: string, posts: number][]; parts: AnalysisView['parts'] } | null {
  const running = a.status === 'running';
  const missing = a.parts.filter((p) => (running ? p.state === 'failed' : p.state !== 'read'));
  if (missing.length === 0) return null;
  const notReached =
    a.reading?.error ?? (a.reading?.status === 'cancelled' ? 'The question was cancelled before their turn came.' : 'Their turn didn’t come.');
  const posts = new Map<string, number>();
  // A post with comments can stand in several pieces and parts: it counts once for each reason, and once in all.
  const counted = new Map<string, Set<number>>();
  for (const piece of missing.flatMap((p) => p.unread ?? [p])) {
    if (running && piece.error === null) continue;
    const why = piece.error ?? notReached;
    if (!piece.ids) posts.set(why, (posts.get(why) ?? 0) + piece.posts);
    else {
      const seen = counted.get(why) ?? counted.set(why, new Set()).get(why)!;
      for (const id of piece.ids) seen.add(id);
      posts.set(why, seen.size);
    }
  }
  const total =
    counted.size > 0 ? new Set([...counted.values()].flatMap((ids) => [...ids])).size : [...posts.values()].reduce((n, p) => n + p, 0);
  return {
    title: `${formatNumber(total)} of ${countWords(a.posts, 'post')} ${total === 1 ? 'wasn’t' : 'weren’t'} read, in ${countWords(missing.length, 'part')}`,
    reasons: [...posts],
    parts: missing,
  };
}

/** Which prompt it was asked from, after its name: the wording or the day it was saved, and whether it was changed. */
export function promptDetails(prompt: NonNullable<AnalysisView['prompt']>, dateTime: (iso: string) => string): string {
  const version = prompt.wording !== null ? `, wording ${prompt.wording}` : prompt.changedAt ? `, as saved ${dateTime(prompt.changedAt)}` : '';
  return `${version}${prompt.changed ? ' · changed before asking' : ''}`;
}

/**
 * How much of what it was written from the answer names; null where it names all, or where that isn't
 * stored. The answer is short on purpose and chooses (#130).
 */
export function restsOnSentence(answer: WrittenAnswer): string | null {
  if (answer.model === null || answer.from === undefined) return null;
  const named = new Set(answer.sections.flatMap((section) => section.statements.flatMap((s) => s.findings))).size;
  return named < answer.from ? `This answer rests on ${formatNumber(named)} of ${countWords(answer.from, 'finding')}; the table has them all.` : null;
}

/** That a request which groups, names, compares or checks got no usable answer; null where all did. */
export const uncomparedSentence = (answer: WrittenAnswer): string | null =>
  answer.uncompared ? 'Not all findings could be compared with each other, so the same statement or name may stand here twice.' : null;

/** What was estimated before the start, beside the real cost. */
export function estimatedWords({ estimate, subscriptionTokens }: AnalysisView): string {
  // The estimate is of dollars: where it expected none and the subscription was asked, it says nothing.
  if (!estimate || (estimate.costUsd === 0 && subscriptionTokens)) return '';
  return estimate.costUsd === null ? ' (no estimate: the price wasn’t known)' : ` (estimated ${usdRange(estimate.costUsd, estimate.costHighUsd)})`;
}

export const excludedSinceSentence = (n: number): string =>
  `${n === 1 ? '1 finding was' : `${formatNumber(n)} findings were`} excluded since this answer was written; the answer was written with ${n === 1 ? 'it' : 'them'}.`;

export const takenBackSentence = (n: number): string =>
  `${n === 1 ? '1 finding was' : `${formatNumber(n)} findings were`} taken back since this answer was written; the answer was written without ${n === 1 ? 'it' : 'them'}.`;

export const unverifiedSentence = (n: number, comments = false): string =>
  `${n === 1 ? '1 finding is' : `${formatNumber(n)} findings are`} marked “unverified”: the reader didn’t quote the ${comments ? 'words of the post or comment it named' : 'post’s words'}, or named a post it wasn’t given. Don’t rely on a marked finding.`;

/** The mark of a statement that rests on nothing, or on less than it named; or on counts alone. */
export const markOf = (s: Statement): string | null =>
  s.counted ? COUNTED : s.findings.length === 0 ? 'no finding named' : s.takenOut > 0 ? 'a finding taken out' : null;

const COUNTED = 'counted from the table';
/** Whether a mark warns, so that it isn't to be relied on. */
export const warns = (s: Statement): boolean => !s.counted && markOf(s) !== null;
export const COUNTED_EXPLANATION = 'A statement “counted from the table” names no finding. The numbers in it are among those the app counted; whether it says the right thing with them isn’t checked.';

export const MARKED_EXPLANATION =
  'A statement is marked when it names no finding, or named one that doesn’t exist or isn’t verified. Don’t rely on a marked statement.';

export const GROUPS_HINT =
  'Texts that differ in a few words count as the same. Only the posts of this selection are counted: repeats that the filter dropped aren’t among them, and where a forward came from isn’t stored.';

export const channelsOf = (g: FindingGroup): string => {
  if (g.comments !== undefined) return commentGroupWords(g);
  const channels = countWords(g.channels, 'channel');
  if (g.copying === 0) return channels;
  if (g.texts === 1) return `${channels}, all with the same text`;
  if (g.channels - g.copying + 1 === g.texts) return `${channels}, ${formatNumber(g.copying)} of them the same text`;
  return `${channels}, ${g.copying === g.channels ? 'all' : `${formatNumber(g.copying)} of them`} copying one another`;
};

/** Who wrote so many comments. Two admins or bots can't be told apart, so of several comments neither one nor two are claimed. */
const countedBy = (by: Exclude<CommentAuthor, 'commenter'>, comments: number): string =>
  by === 'channel' ? 'the channel itself' : comments === 1 ? AUTHOR_WORDS[by] : `${by}s`;

/** How much a group of comments is: comments and posts, and the commenters only under one post. */
function commentGroupWords({ comments, posts, commenters, by }: FindingGroup): string {
  if (by && by !== 'commenter') return `${countWords(comments!, 'comment')} by ${countedBy(by, comments!)} under ${countWords(posts!, 'post')}`;
  return commentersWords(comments!, posts!, commenters);
}

/** Under one post by how many commenters, where that is known; over several posts never how many people. */
const commentersWords = (comments: number, posts: number, commenters: number | undefined): string =>
  commenters === undefined
    ? `${countWords(comments, 'comment')} under ${countWords(posts, 'post')}`
    : comments === 1
      ? '1 comment'
      : commenters === 1
        ? `${countWords(comments, 'comment')}, all by one commenter`
        : `${countWords(comments, 'comment')} by ${countWords(commenters, 'commenter')}`;

/** How many of the comments of a statement are by commenters; the channel, an admin and a bot are none. */
const byCommenters = ({ comments, channel = 0, admin = 0, bot = 0 }: CommentsSaid): number => comments - channel - admin - bot;

/** Beside a statement every comment it cites is counted: those by the channel itself, admins and bots by name. */
function statementWords(said: CommentsSaid): string {
  const { comments, posts, commenters } = said;
  const others = (['channel', 'admin', 'bot'] as const).flatMap((by) => (said[by] ? [{ n: said[by], who: countedBy(by, said[by]) }] : []));
  const [first, ...rest] = others;
  if (!first) return commentersWords(comments, posts, commenters);
  const each = (of: typeof others) => of.map(({ n, who }) => `${formatNumber(n)} by ${who}`);
  const own = byCommenters(said);
  if (posts === 1 && own === 0) return [`${countWords(first.n, 'comment')} by ${first.who}`, ...each(rest)].join(', ');
  // Beside commenters, the first number is of their comments alone and the others come on top of it.
  if (commenters !== undefined) {
    const who = commenters > 1 ? countWords(commenters, 'commenter') : own === 1 ? 'a commenter' : 'one commenter';
    return [`${countWords(own, 'comment')} by ${who}`, ...each(others)].join(', ');
  }
  // Without them it is of all, and the others are among them.
  const among = first.n === comments ? 'all' : `${formatNumber(first.n)} of them`;
  return [`${countWords(comments, 'comment')} under ${countWords(posts, 'post')}`, `${among} by ${first.who}`, ...each(rest)].join(', ');
}

/** Several comments of one person can read as several voices: that is marked so that it is seen. */
export const ofOnePerson = ({ comments, commenters }: { comments?: number; commenters?: number }): boolean => commenters === 1 && comments! > 1;

export const statementOfOnePerson = (said: CommentsSaid): boolean => ofOnePerson({ comments: byCommenters(said), commenters: said.commenters });

/** Beside a statement about comments, how many say what it rests on; null where no comment is among them. */
export const saidByWords = ({ said }: Statement): string | null =>
  said
    ? [said.posts ? countWords(said.posts, 'post') : null, statementWords(said.comments)]
        .filter(Boolean)
        .join(' · ')
    : null;

/**
 * For and against the posts, with the unsure and the not judged beside them, as Jev judged each comment
 * that was read when the question was asked; shares only where the page of the comment set gives them.
 */
export function sidesSentence(counts: SideCounts, read: number): string {
  const { support, oppose, mixed, unrelated, unsure, none } = counts;
  if (read === 0) return 'No comment was read, so nothing says how many are for or against their posts.';
  if (none === read) return `Jev hadn’t judged ${read === 1 ? 'the 1 comment that was read' : `any of the ${formatNumber(read)} comments that were read`} when the question was asked, so nothing says how many are for or against their posts.`;
  const percent = new Map(sideParts(counts).map((p) => [p.key, p.percent]));
  // A few of many are “under 1%”, as on the page of the set.
  const share = (side: Exclude<Side, 'none'>) => (percent.get(side) != null ? ` (${percent.get(side) || 'under 1'}%)` : '');
  const parts = [
    `${formatNumber(support)} for${share('support')}`,
    `${formatNumber(oppose)} against${share('oppose')}`,
    ...(mixed > 0 ? [`${formatNumber(mixed)} both${share('mixed')}`] : []),
    `${formatNumber(unrelated)} no side${share('unrelated')}`,
    `${formatNumber(unsure)} unsure${share('unsure')}`,
  ];
  const judged = [...percent.values()].some((p) => p !== null) ? ` Percentages are of the ${formatNumber(read - none)} judged.` : '';
  const which = read === 1 ? 'the 1 comment that was read stands to its post' : `the ${formatNumber(read)} comments that were read stand to their posts`;
  return `How ${which}, as Jev had judged when the question was asked: ${parts.join(', ')} and ${formatNumber(none)} not judged.${judged}`;
}

export const hasShares = (counts: SideCounts): boolean => sideParts(counts).some((p) => p.percent !== null);

/** What stands in place of an answer no model was asked to write. */
export function emptyAnswerSentence(a: AnalysisView): string {
  // Verified findings that no model was asked about: they were excluded when it was to be written.
  if (a.findings > a.unverified) return 'There was nothing to write an answer from: every verified finding had been excluded by hand.';
  return `The readers found nothing about this question${a.unverified > 0 ? ' that could be checked' : ''}${a.postsRead === a.posts ? '' : ' in the posts that were read'}.`;
}

/** Why there is no answer, from how the latest job ended. */
export function missingAnswerReason(run: { status: string; error?: string | null } | null): string | undefined {
  return run?.status === 'cancelled' ? 'The question was cancelled.' : run?.error?.replace(`${ANSWER_FAILED} `, '');
}

export const answerGroups = (answer: WrittenAnswer): WrittenAnswer['groups'] =>
  answer.groups.filter((g) => g.findings.length > 1).sort((x, y) => y.channels - x.channels || y.findings.length - x.findings.length);

/** Before the link or name of the result whose cited posts alone were asked. */
/** With `commentedOf`, of the cited posts only those with comments were asked (#125): that many are cited. */
export const onlyPostsWords = (posts: number, commentedOf?: number): string =>
  commentedOf === undefined
    ? `Asked of only ${countWords(posts, 'post')}, ${posts === 1 ? 'the one' : 'those'} `
    : `Asked of only those with fetched comments among the ${countWords(commentedOf, 'post')} `;
export const citedByWords = (kind: ResultKind): string => `cited by ${kind === 'digest' ? 'the digest' : 'the result of'} `;
export const DELETED_WORDS = ', which was deleted';

export const TAKEN_OVER_FROM = 'The findings were taken over from ';
export const NO_POST_READ_AGAIN = 'No post was read again.';

/** What a refreshed analysis says of the findings it didn't read itself (#161). */
export const takenOverSentence = ({ posts, from, readAt }: { posts: number; from: string; readAt: string }): string =>
  `The findings of ${posts.toLocaleString('en-US')} ${posts === 1 ? 'post' : 'posts'} were taken over from ${from}, read on ${readAt.slice(0, 10)}: ${posts === 1 ? 'its text is' : 'their texts are'} the same, so no reader read ${posts === 1 ? 'it' : 'them'} again.`;
