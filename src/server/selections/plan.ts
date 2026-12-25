// What making a new selection takes: the posts with the answers that are there already, and those
// Jev has to be asked about. The preview, the estimate and the job all plan here, so that they can't
// disagree.

import * as db from '../db.js';
import { textsOfCollection } from './kept.js';
import { applyThresholds, type JevInput, type JevSettings } from '../pipeline/jev.js';
import type { FilterBrief } from '../pipeline/brief.js';
import { sameQuestion, sameSetting, type SelectionSettings } from '../../shared/selectionSettings.js';
import { appliedRules, prefilterStored } from './prefiltering.js';
import type { PrefilterRules, PrefilterVerdict } from '../pipeline/prefilter.js';
import type { Id, JevVerdict } from '../../shared/types.js';
import { isWithoutAnswer, jevWasOff } from '../../shared/verdicts.js';
import { judge, type JudgedPost } from './judge.js';
import { answersElsewhere, collectionsWhoseAnswersCount } from '../db/merged.js';
import { askedNow, questionOf, recordedContext, requestSettings, type AskContext } from './question.js';
import type { Source } from './source.js';

export interface PostToAsk extends JevInput {
  postId: number;
}

export interface Plan {
  /** Every post with the verdict it gets as far as it is known; a post still to be asked has none. */
  posts: JudgedPost[];
  /** The posts as the source has them, in the same order. */
  before: db.SelectionPostRow[];
  /** The rules the prefilter was run with again; null when the source's verdicts stand. */
  rules: PrefilterRules | null;
  /**
   * Whether every answer is one to the question as it is put now. False when none is needed: for a
   * change of thresholds, and of rules that let no post in, the source's answers are taken over
   * together, whatever they were asked.
   */
  asks: boolean;
  toAsk: PostToAsk[];
  /** Posts whose answer is taken from a selection that asked the same. */
  reused: number;
  /** Posts among those to ask that Jev refused before. */
  refusedBefore: number;
  brief: FilterBrief;
  /** The settings of the requests. */
  jev: JevSettings;
  /** Why answers that are there can't be used; null when they can or none are needed. */
  why: string | null;
}

const unanswered = (p: { prefilter: string | null; jev: JevVerdict | null }) =>
  p.prefilter === 'keep' && (!p.jev || isWithoutAnswer(p.jev.reason));

/** The posts with the prefilter's new verdicts. One that is dropped now has no answer: nothing would show or count it. */
const filterAgain = (rows: db.SelectionPostRow[], verdicts: Map<number, PrefilterVerdict>): db.SelectionPostRow[] =>
  rows.map((row) => {
    const { keep, reason } = verdicts.get(row.postId)!;
    return { ...row, prefilter: keep ? 'keep' : 'drop', prefilterReason: reason, jev: keep ? row.jev : null };
  });

/** Every post of a collection, none of them judged. */
const unjudged = (collectionId: Id): db.SelectionPostRow[] =>
  db.postsInReadingOrder(collectionId).map((p) => ({ postId: p.id, channelTgId: p.channelTgId, prefilter: null, prefilterReason: null, jev: null }));

export function planSelection(source: Source, settings: SelectionSettings, askAgain = false): Plan {
  const rows = source.fresh ? unjudged(source.collectionId) : db.selectionPostRows(source.selectionId);
  const jev = requestSettings(source.snapshot, settings);
  const brief = settings.criteria;
  const questionChanged = !sameQuestion(source.start.settings, settings);
  const rulesChanged = source.fresh !== undefined || !sameSetting('prefilter', source.start.settings, settings);
  const rules = rulesChanged ? appliedRules(source.snapshot, settings.prefilter).rules : null;
  const filtered = rules ? filterAgain(rows, prefilterStored(source.collectionId, rules)) : rows;
  const passed = new Set(rows.filter((r) => r.prefilter === 'keep').map((r) => r.postId));
  const passing = filtered.filter((r) => r.prefilter === 'keep');
  const asks = source.fresh !== undefined || questionChanged || passing.some((r) => !passed.has(r.postId)) || (askAgain && passing.some(unanswered));
  if (!asks) {
    return { posts: judge(source, filtered, settings), before: rows, rules, asks, toAsk: [], reused: 0, refusedBefore: 0, brief, jev, why: null };
  }
  /** With Jev off, then and now, every post that passes is kept unasked. */
  const off = source.jevOff && !jev.enabled;
  /** The source asked the same, so a post it got no answer for isn't asked again unless the user says so. */
  const askedSame = !source.fresh && !questionChanged && !askAgain && recordedContext(source.snapshot) !== null;

  const context = askedNow({ brief, model: jev.model, askKind: jev.askKind, maxCharsPerPost: jev.maxCharsPerPost });
  const texts = textsOfCollection(source.collectionId);
  const answers = storedAnswers(source, context, texts, new Set(passing.map((r) => r.postId)));
  const toAsk: PostToAsk[] = [];
  let reused = 0;
  let refusedBefore = 0;
  const posts = filtered.map((row): JudgedPost => {
    let verdict: JevVerdict | null = null;
    if (row.prefilter === 'keep') {
      const answer = answers.get(row.postId);
      if (off) {
        verdict = { relevance: 1, signal: 1, kind: null, keep: true, reason: null };
      } else if (answer) {
        reused++;
        verdict = { ...answer, ...applyThresholds(answer, settings) };
      } else if (askedSame && passed.has(row.postId) && unanswered(row)) {
        verdict = row.jev;
      } else {
        const post = texts.get(row.postId)!;
        toAsk.push({ key: String(row.postId), postId: row.postId, channel: post.channel, text: post.text });
        if (row.jev?.reason === 'jev_refusal') refusedBefore++;
      }
    }
    const kept = row.prefilter !== 'drop' && verdict?.keep === true;
    const withoutAnswer = row.prefilter !== 'drop' && (!verdict || isWithoutAnswer(verdict.reason));
    return { ...row, verdict, kept, withoutAnswer };
  });
  // Of a merged collection's first selection (#159) only where there is a selection to start from and nothing at all could be used.
  const couldTell = source.fresh ? source.selectionId !== '' && reused === 0 && !jevWasOff(source.snapshot) : true;
  const unrecorded = couldTell && recordedContext(source.snapshot) === null && !source.jevOff && toAsk.length > 0;
  return {
    posts,
    before: rows,
    rules,
    asks,
    toAsk,
    reused,
    refusedBefore,
    brief,
    jev,
    why: unrecorded
      ? source.fresh
        ? 'The selection of the part didn’t record everything Jev was asked (its criteria, model or text limit), so stored answers like its own can’t be trusted to answer the same question, and these posts are asked again.'
        : 'The selection you started from didn’t record everything Jev was asked (its criteria, model or text limit), so its answers can’t be trusted to answer the same question, and none of them are used.'
      : null,
  };
}

/**
 * The answers of the collection's selections that answer the question of `context`, by post. The
 * source's come first, then the newest, until each `needed` post has one. A refusal or a failed
 * request is no answer.
 */
function storedAnswers(
  source: Source,
  context: AskContext,
  texts: Map<number, { channel: string; text: string }>,
  needed: Set<number>,
): Map<number, JevVerdict> {
  // Of a merged collection also the selections of what it was made from, which judged other posts with other numbers.
  const [own, ...others] = collectionsWhoseAnswersCount(source.collectionId);
  const ids: { id: Id; of: Id }[] = [
    ...[source.selectionId, ...db.selectionIdsOfCollection(own!).filter((id) => id !== source.selectionId)]
      .filter((id) => id !== '')
      .map((id) => ({ id, of: db.selectionRecord(id)?.collectionId ?? own! })),
    ...others.flatMap((of) => db.selectionIdsOfCollection(of).map((id) => ({ id, of }))),
  ];
  const wanted = new Map<number, string>();
  const question = (postId: number) => {
    let q = wanted.get(postId);
    if (q === undefined) wanted.set(postId, (q = questionOf(texts.get(postId)!, context)));
    return q;
  };
  const same = questionOf({ channel: '', text: '' }, context);
  const answers = new Map<number, JevVerdict>();
  for (const { id, of } of ids) {
    if (answers.size === needed.size) break;
    const theirs = recordedContext(db.selectionSnapshot(id));
    // The parts that don't depend on the post are compared once; a selection that asked otherwise is skipped.
    if (!theirs || questionOf({ channel: '', text: '' }, theirs) !== same) continue;
    if (of === source.collectionId) {
      for (const row of db.selectionPostRows(id)) {
        if (!needed.has(row.postId) || answers.has(row.postId) || !row.jev || isWithoutAnswer(row.jev.reason)) continue;
        if (questionOf(texts.get(row.postId)!, theirs) === question(row.postId)) answers.set(row.postId, row.jev);
      }
      continue;
    }
    // The same post by channel and message number; its channel's title may have changed since.
    for (const row of answersElsewhere(id, source.collectionId)) {
      if (!needed.has(row.postId) || answers.has(row.postId) || isWithoutAnswer(row.jev.reason)) continue;
      const mine = texts.get(row.postId)!;
      if (questionOf({ channel: '', text: row.text }, theirs) === questionOf({ channel: '', text: mine.text }, context)) {
        answers.set(row.postId, row.jev);
      }
    }
  }
  return answers;
}
