// The files of a comment set's export: a row for each post, a row for each chosen comment and the
// method note. Every number is the one the set's page shows, worked out by the same functions.

import { reliabilityOf } from '../comments/reliability.js';
import { askedWith, judgedComments, type StoredComment } from '../db/commentAnswers.js';
import { commentUrl } from '../db/commentEntries.js';
import { commentSetView } from '../db/comments.js';
import { AUTHOR_WORDS } from '../../shared/analysisWords.js';
import { askedWords, stateWords } from '../../shared/commentSetWords.js';
import { addTallies, channelsOf, stanceJudged } from '../../shared/commentFind.js';
import { capOf, MOST_WINDOW } from '../comments/plan.js';
import { SHARE_IS_A_HINT } from '../../shared/commentReliability.js';
import { formatNumber } from '../../shared/format.js';
import { countWords } from '../../shared/words.js';
import {
  addReactions,
  countedStance,
  MIN_FOR_SHARE,
  ownValue,
  reactionParts,
  shares,
  type CountingRules,
  type OwnTally,
  type Reaction,
  type ReactionPart,
} from '../../shared/commentNumbers.js';
import { UNMEASURED, YES_FROM, type SetQuestion } from '../../shared/commentQuestions.js';
import type { CommentPostView } from '../../shared/comments.js';
import { csv, CSV_RULE, isoDate } from './csv.js';
import { htmlPage, toMarkdown, type Block } from './doc.js';
import { at, isolated, originBlocks, percent } from './note.js';
import { CELL_RULE, originCell } from './origin.js';
import { originsOfSelection } from '../db/combined.js';
import { originsOfASelection } from '../db/origins.js';
import { originColumnName } from '../../shared/origin.js';

type ExportedSet = NonNullable<ReturnType<typeof commentSetView>>;

const str = (n: number | null) => (n === null ? '' : String(n));

/** The user's words within a header or a line, kept from turning the direction of what follows. */
const quoted = (words: string): string => `“⁨${words}⁩”`;

/** The sides towards the post in their fixed order, as a file names them. */
const SIDE_COLUMNS = [
  ['support', 'support'],
  ['oppose', 'oppose'],
  ['mixed', 'mixed'],
  ['unrelated', 'no side'],
  ['unsure', 'unsure'],
] as const;

/** A count and its share, both empty where nothing was judged; the share empty where the page has none. */
function countAndShare(count: number, of: number, part: ReactionPart | undefined, hasShares: boolean): [string, string] {
  if (of === 0) return ['', ''];
  // The page leaves out what no comment has; its share is then none of the whole.
  return [String(count), hasShares ? String(part?.percent ?? 0) : ''];
}

function reactionCells(r: Reaction): string[] {
  const parts = new Map(reactionParts(r).map((p) => [p.key, p]));
  const stance = shares(SIDE_COLUMNS.map(([key]) => r[key]));
  const hostile = parts.get('hostile');
  return [
    String(stanceJudged(r)),
    ...SIDE_COLUMNS.flatMap(([key]) => countAndShare(r[key], stanceJudged(r), parts.get(key), stance !== null)),
    String(r.hostileOf),
    ...countAndShare(r.hostile, r.hostileOf, hostile, hostile?.percent != null),
    String(r.without),
    String(r.open),
  ];
}

const REACTION_HEAD = [
  'judged for their stance',
  ...SIDE_COLUMNS.flatMap(([, name]) => [name, `${name} (%)`]),
  'judged for hostility',
  'hostile',
  'hostile (%)',
  'without an answer',
  'not asked yet',
];

const questionName = (n: number, q: SetQuestion) => `question ${n + 1} ${quoted(q.words)}`;

const ownHead = (questions: SetQuestion[]): string[] =>
  questions.flatMap((q, n) => [
    `${questionName(n, q)}, answered`,
    ...q.values.flatMap((v) => [`${questionName(n, q)} = ${quoted(v.words)}`, `${questionName(n, q)} = ${quoted(v.words)} (%)`]),
    `${questionName(n, q)}, no answer`,
  ]);

/** The share of each value of a question, as the page works it out; null under the fewest. */
const ownShares = (q: SetQuestion, tally: OwnTally) => shares(q.values.map((v) => tally.counts[v.key] ?? 0));

const ownCells = (questions: SetQuestion[], own: OwnTally[]): string[] =>
  questions.flatMap((q) => {
    const tally = own.find((t) => t.id === q.id)!;
    const share = ownShares(q, tally);
    return [
      String(tally.answered),
      ...q.values.flatMap((v, i) => (tally.answered === 0 ? ['', ''] : [String(tally.counts[v.key] ?? 0), share ? String(share[i]) : ''])),
      String(tally.without),
    ];
  });

/** Why a post has no comments here, or not all; also of a post whose turn hasn't come, which the page leaves to its sentence about the running fetch. */
const whyMissing = (p: CommentPostView) => stateWords(p, false);

function postsCsv(set: ExportedSet): string {
  // Of a combined selection or a merged collection each post has an origin (#162).
  const origins = originsOfASelection(set.selectionId);
  const originOf = origins ? originsOfSelection(set.selectionId, set.posts.map((p) => p.postId)) : null;
  const originHead = origins ? [originColumnName(set.questions.map((q) => ({ name: q.words })))] : [];
  const head = [
    'date (UTC)', 'channel', ...originHead, 'link', 'beginning of its text', 'comments there are', 'comments read', 'comments judged',
    'without text', 'by the channel', 'by an anonymous admin', 'by bots', ...REACTION_HEAD, ...ownHead(set.questions),
    'accounts that wrote most', 'comments they wrote', 'of comments by commenters', 'why comments are missing',
  ];
  const row = (p: CommentPostView) => {
    const r = p.reaction;
    const few = p.fewAccounts;
    return [
      isoDate(p.date), p.channelTitle, ...(originOf ? [originCell(originOf.get(p.postId)?.names ?? [])] : []), p.url, p.excerpt, str(p.total), String(p.read), String(r.judged),
      String(r.noText), String(r.channel), String(r.admin), String(r.bot), ...reactionCells(r), ...ownCells(set.questions, p.own),
      ...(few ? [String(few.top.length), String(few.wrote), String(few.of)] : ['', '', '']),
      whyMissing(p) ?? '',
    ];
  };
  return csv([head, ...set.posts.map(row)]);
}

/** Why a comment has no answer to a question: it is never asked, not yet, or nothing came. */
const missing = (answer: unknown, asked: boolean): string | null =>
  !asked ? 'not asked' : answer === undefined ? 'not asked yet' : answer === null ? 'no answer' : null;

const sideName = (side: string): string => SIDE_COLUMNS.find(([key]) => key === side)![1];

function answerCells(c: StoredComment, rules: CountingRules, questions: SetQuestion[], yesFrom: number): string[] {
  const asked = c.sender === 'commenter' && c.text;
  const stanceAsked = asked && rules.postHasText;
  const noStance = missing(c.stance, stanceAsked);
  const noHostile = missing(c.hostile, asked);
  return [
    noStance ?? sideName(c.stance!),
    noStance === null && c.confidence != null ? String(c.confidence) : '',
    noStance ?? sideName(countedStance(c, rules)!),
    noHostile ?? String(c.hostile),
    noHostile === null ? (c.hostile! >= rules.hostileFrom ? 'yes' : 'no') : '',
    ...questions.map((q) => {
      const answer = c.own?.[q.id];
      return missing(answer, asked) ?? q.values.find((v) => v.key === ownValue(answer!, yesFrom))!.words;
    }),
  ];
}

/**
 * One row for each chosen comment. A commenter has a number within the post alone: with the
 * collection's number, sorting the file would list what one account wrote under many posts.
 */
function commentsCsv(set: ExportedSet): string {
  const head = [
    'post', 'date (UTC)', 'link', 'text', 'answers a comment', 'written by', 'commenter (numbered within this post)',
    'stance, as Jev gave it', 'confidence of the stance', 'counted as', 'probability of hostile', 'counted as hostile',
    ...set.questions.map((q, n) => questionName(n, q)),
  ];
  const comments = judgedComments(set.id);
  const yesFrom = set.settings.yesFrom ?? YES_FROM;
  const rows = set.posts.flatMap((p) => {
    const rules: CountingRules = { postHasText: p.hasText, hostileFrom: set.settings.hostileFrom, sureFrom: set.settings.sureFrom };
    const numbers = new Map<number, number>();
    return (comments.get(p.postId)?.chosen ?? []).map((c) => {
      if (c.commenterId !== null && !numbers.has(c.commenterId)) numbers.set(c.commenterId, numbers.size + 1);
      return [
        p.url, isoDate(c.date), commentUrl(p.url, c.msgId), c.words, c.replyTo === null ? 'no' : 'yes', AUTHOR_WORDS[c.sender],
        c.commenterId === null ? '' : String(numbers.get(c.commenterId)), ...answerCells(c, rules, set.questions, yesFrom),
      ];
    });
  });
  return csv([head, ...rows]);
}

/** A count and its share in a line of the note; the share only where the page has one. */
const counted = (count: number, share: number | null | undefined) =>
  `${formatNumber(count)}${share == null ? '' : ` (${share === 0 && count > 0 ? 'under 1' : share} %)`}`;

/** The five sides together and the hostile ones, as one line, each with what it rests on where that isn't every judged comment. */
function reactionLine(r: Reaction, posts: number): string {
  if (r.judged === 0) return 'No comment judged.';
  const parts = new Map(reactionParts(r).map((p) => [p.key, p]));
  const hasShares = shares(SIDE_COLUMNS.map(([key]) => r[key])) !== null;
  const of = (n: number) => (n === r.judged ? '' : `, of ${formatNumber(n)}`);
  const sides = SIDE_COLUMNS.map(([key, name]) => `${name} ${counted(r[key], hasShares ? (parts.get(key)?.percent ?? 0) : null)}`).join(', ');
  const said = [
    ...(stanceJudged(r) > 0 ? [`${sides}${of(stanceJudged(r))}`] : []),
    ...(r.hostileOf > 0 ? [`hostile ${counted(r.hostile, parts.get('hostile')?.percent)}${of(r.hostileOf)}`] : []),
  ];
  return `From ${countWords(r.judged, 'judged comment')} under ${countWords(posts, 'post')}: ${said.join('; ')}.`;
}

const ownLines = (questions: SetQuestion[], own: OwnTally[]): string[] =>
  questions.flatMap((q, n) => {
    const tally = own.find((t) => t.id === q.id);
    // Without an answer there is nothing to count.
    if (!tally || tally.answered === 0) return [];
    const share = ownShares(q, tally);
    const values = q.values.map((v, i) => `${quoted(v.words)} ${counted(tally.counts[v.key] ?? 0, share?.[i])}`);
    return [`Question ${n + 1}: ${values.join(', ')}, of ${formatNumber(tally.answered)} answered.`];
  });

function togetherBlocks(set: ExportedSet): Block[] {
  const judgedPosts = (posts: CommentPostView[]) => posts.filter((p) => p.reaction.judged > 0).length;
  const whole = addReactions(set.posts.map((p) => p.reaction));
  const own = ownLines(set.questions, addTallies(set.posts.map((p) => p.own)));
  if (whole.judged === 0 && own.length === 0) return [];
  const channels = channelsOf(set.posts).filter((c) => c.posts > 0);
  return [
    { h: 3, text: 'All posts together' },
    { p: reactionLine(whole, judgedPosts(set.posts)) },
    ...own.map((p): Block => ({ p })),
    ...(channels.length > 1
      ? [
          { p: 'By channel. The comments of each channel are put together, so a post with many comments weighs more than a post with few.' } satisfies Block,
          {
            list: channels.map((c) => {
              const said = [reactionLine(c.reaction, judgedPosts(set.posts.filter((p) => p.channelId === c.channelId))), ...ownLines(set.questions, c.own)];
              // English first and the numbers as a piece of their own, so that a channel's name in another direction turns nothing round.
              return `Channel ⁨${c.channelTitle}⁩: ${isolated(said.join(' '))}`;
            }),
          } satisfies Block,
        ]
      : []),
  ];
}

/** Posts with fewer comments here than Telegram counted: by a limit of the post, or although none was reached. */
function fewerThanCounted({ posts, settings }: ExportedSet): { limited: number; others: number } {
  const fewer = posts.filter((p) => p.state === 'read' && p.why === null && p.total !== null && p.total > p.read);
  const limited = fewer.filter((p) => {
    const most = capOf(p.total!, { perPost: settings.perPost, share: settings.share ?? null, remaining: Infinity });
    // A ranking leaves some out before it counts, so there only a full number says that the limit was reached.
    return settings.choose === 'most' ? p.read >= most : p.total! > most;
  }).length;
  return { limited, others: fewer.length - limited };
}

/** Which posts have no comments here, or not all that they have, by the reason. */
function missingBlocks(set: ExportedSet): Block[] {
  const leftOut = set.posts.filter((p) => p.state === 'left_out').length;
  const cut = set.posts.filter((p) => p.why === 'total_limit').length;
  const { limited, others } = fewerThanCounted(set);
  const reasons = new Map<string, number>();
  for (const p of set.posts) {
    // The limit for the whole fetch has its own sentence.
    const why = p.state === 'left_out' || p.why === 'total_limit' ? null : whyMissing(p);
    if (why) reasons.set(why, (reasons.get(why) ?? 0) + 1);
  }
  const atLimit = [
    ...(leftOut > 0 ? [`${countWords(leftOut, 'post was', 'posts were')} left out`] : []),
    ...(cut > 0 ? [`${countWords(cut, 'post was', 'posts were')} read only partly`] : []),
  ].join(' and ');
  const otherReason =
    set.settings.choose === 'most'
      ? 'comments by the channel itself, an anonymous admin or a bot aren’t ranked, and Telegram’s number can take in messages that are no comments.'
      : 'its number can take in messages that are no comments.';
  return [
    ...(atLimit ? [{ p: `The limit for the whole fetch was reached: ${atLimit}.` } satisfies Block] : []),
    ...(limited > 0 ? [{ p: `${countWords(limited, 'post has', 'posts have')} more comments than were read, because of the limit per post or the share.` } satisfies Block] : []),
    ...(others > 0 ? [{ p: `${countWords(others, 'post has', 'posts have')} fewer comments here than Telegram counted, although no limit was reached: ${otherReason}` } satisfies Block] : []),
    ...(reasons.size > 0
      ? [
          { p: 'Posts without comments here, or with only a part of them; posts.csv says which:' } satisfies Block,
          { list: [...reasons].map(([why, n]) => `${why}: ${countWords(n, 'post')}`) } satisfies Block,
        ]
      : []),
  ];
}

/** That answers are missing and why; null while Jev is still being asked, which stands at the top. */
function lackingSentence(set: ExportedSet, judged: boolean): string | null {
  const waiting = set.posts.reduce((n, p) => n + p.waiting, 0);
  if (waiting === 0 || set.status === 'being_made' || set.judgedBy?.status === 'running') return null;
  return [
    ...(judged ? [`${countWords(waiting, 'comment lacks', 'comments lack')} at least one answer.`] : []),
    ...(set.judgedBy?.status === 'cancelled' ? ['The judging was cancelled.'] : []),
    ...(set.judgedBy?.status === 'failed' && set.judgedBy.error ? [set.judgedBy.error] : []),
  ].join(' ') || null;
}

function judgementBlocks(set: ExportedSet): Block[] {
  const asked = askedWith(set.id);
  const { sureFrom, hostileFrom, yesFrom = YES_FROM } = set.settings;
  const lacking = lackingSentence(set, asked.length > 0);
  const aboutTheApps = asked.filter((a) => !a.own);
  const reliability = reliabilityOf(set.languages, aboutTheApps);
  return [
    { h: 3, text: 'The judgement' },
    ...(asked.length === 0
      ? [{ p: `Jev, the model that judges comments, has judged none of this set.${lacking ? ` ${lacking}` : ''}` } satisfies Block]
      : [
          {
            p: 'Jev, a model, judges each comment together with its post and the comment it answers, or without that one where it wasn’t read: which side it takes on the post, and whether it is hostile. A side is of the whole comment, not of one argument in it.',
          } satisfies Block,
          ...(lacking ? [{ p: lacking } satisfies Block] : []),
          { facts: [['Model', [...new Set(asked.map((a) => `${a.model}, wording ${a.wording} of the request`))].join('; ')]] } satisfies Block,
          {
            list: [
              '“Mixed” comments both support and oppose the post. “No side” are those about something else, those that only ask or inform, and those that don’t show their side.',
              `A side with a confidence under ${percent(sureFrom)} is “unsure”. Unsure comments count as judged and often take a side, so there are probably more for and against than shown.`,
              `“Hostile” are insults, threats and contempt for a group, not sharp criticism alone: every comment that Jev finds at least ${percent(hostileFrom)} likely to be that, whatever its side.`,
              `A share is a part of the comments with an answer to that question, and there is none under ${MIN_FOR_SHARE} of them.`,
              'Comments without words, and those by the channel itself, an anonymous admin or a bot, aren’t asked about. Under a post without text, no side is asked for.',
            ],
          } satisfies Block,
          { p: reliability ? `${SHARE_IS_A_HINT} ${reliability}` : SHARE_IS_A_HINT } satisfies Block,
        ]),
    ...(set.questions.length > 0
      ? [
          { p: `The user’s own questions. ${UNMEASURED} A yes counts from ${percent(yesFrom)} on.` } satisfies Block,
          {
            list: set.questions.map(
              (q, n) => `Question ${n + 1}: ${quoted(q.words)}, ${q.kind === 'yesno' ? 'yes or no' : `one of ${q.values.map((v) => quoted(v.words)).join(', ')}`}`,
            ),
          } satisfies Block,
        ]
      : []),
  ];
}

const PEOPLE =
  'The app stores no name, username or account number of a commenter. In comments.csv, “commenter” is a number within one post, in the order of appearance: the numbers start again under each post. The same person can write under two posts: these files don’t say when, and add nobody up over posts. The channel itself, anonymous admins and bots are no commenters. The texts are as they were written, so they can name people, and a link leads to the original on Telegram, where the writer’s name can be seen.';

const FEW =
  'Where the three accounts that wrote most under a post wrote more than a third of at least 20 comments by commenters, posts.csv says how many they wrote.';

const FILES =
  'posts.csv has a row for each post of the set, comments.csv a row for each comment that was read and chosen. An empty cell in posts.csv is a number that can’t be given: Telegram gave none, nothing was judged, or there are too few comments for it. A 0 is a count of none; as a share beside a count above 0 it means under 1 %.';

function stateSentence({ status, run, judgedBy }: ExportedSet): string | null {
  if (status === 'being_made') return 'The comments were still being fetched when this was made.';
  if (status === 'incomplete') {
    return run?.status === 'cancelled' ? 'The fetch was cancelled: what was read is here.' : `The fetch didn’t finish. ${run?.error ?? 'What was read is here.'}`;
  }
  return judgedBy?.status === 'running' ? 'Jev was still judging the comments when this was made.' : null;
}

function note(set: ExportedSet): Block[] {
  const judged = set.posts.reduce((n, p) => n + p.reaction.judged, 0);
  const state = stateSentence(set);
  const listed = set.posts.filter((p) => p.state !== 'no_number' && p.state !== 'none').length;
  return [
    { h: 1, text: 'Comments of a selection' },
    { h: 2, text: 'Method note' },
    { p: `Made from what is stored with the comments fetched on ${at(set.createdAt)}, not by a model. This export has the whole set, every post of it, however its page was filtered or sorted.`, quiet: true },
    ...(state ? [{ p: [{ bold: state }] } satisfies Block] : []),
    { p: 'These are the commenters under these posts, not public opinion.' },
    { h: 3, text: 'What was fetched' },
    { p: askedWords(set.settings) },
    ...(set.settings.choose === 'most'
      ? [{ p: `Telegram can’t sort comments by popularity: the oldest ${formatNumber(MOST_WINDOW)} comments of a post, or all of them where it has fewer, were ranked by their reactions and the replies among them. The comments counted as read here and in posts.csv are the ones chosen from that ranking.` } satisfies Block]
      : []),
    {
      facts: [
        ['Comments read', formatNumber(set.comments)],
        ['Comments these posts have', `${set.existOpen ? 'at least ' : ''}${formatNumber(set.exist)}`],
        ['Comments judged', formatNumber(judged)],
        ['Posts with comments read', `${formatNumber(set.postsWithComments)} of ${formatNumber(listed)} that have comments`],
      ],
    },
    ...missingBlocks(set),
    { p: 'A comment read only to say what another one answers is in no file and no number.' },
    ...judgementBlocks(set),
    ...togetherBlocks(set),
    { h: 3, text: 'People' },
    { p: PEOPLE },
    { p: FEW },
    { h: 3, text: 'The files' },
    { p: `${FILES} ${CSV_RULE}`, quiet: true },
    ...(originsOfASelection(set.selectionId) ? [{ p: `In posts.csv, the column of the origin names where each post came from. ${CELL_RULE}`, quiet: true } satisfies Block] : []),
    ...originBlocks(set.selectionId),
  ];
}

export function commentSetFiles(set: ExportedSet): Record<string, string> {
  const blocks = note(set);
  return {
    'posts.csv': postsCsv(set),
    'comments.csv': commentsCsv(set),
    'method.md': toMarkdown(blocks),
    'method.html': htmlPage('Comments of a selection', blocks),
  };
}
