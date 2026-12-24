// What making a new selection takes: the posts with the answers that are there already, and those
// Jev has to be asked about. The preview, the estimate and the job all plan here, so that they can't
// disagree.

import { getConfig } from '../config.js';
import * as db from '../db.js';
import { applyThresholds, type JevInput, type JevSettings } from '../pipeline/jev.js';
import type { FilterBrief } from '../pipeline/brief.js';
import { sameQuestion, type SelectionSettings } from '../../shared/selectionSettings.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { Id, JevVerdict } from '../../shared/types.js';
import { isWithoutAnswer } from '../../shared/verdicts.js';
import { judge, type JudgedPost } from './judge.js';
import { askedNow, questionOf, recordedContext, type AskContext } from './question.js';
import type { Source } from './source.js';

export interface PostToAsk extends JevInput {
  postId: number;
}

export interface Plan {
  /** Every post with the verdict it gets as far as it is known; a post still to be asked has none. */
  posts: JudgedPost[];
  /** Whether Jev's answers are those to the new question: false for a change of thresholds only. */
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

/** The settings of new requests: the source's where it kept them, the config's where not. */
function requestSettings(source: Source, settings: SelectionSettings): JevSettings {
  const config = getConfig().jev;
  const jev = source.snapshot?.jev;
  return {
    enabled: config.enabled,
    model: settings.model,
    relevanceThreshold: settings.relevanceThreshold,
    minSignal: settings.minSignal,
    askKind: valueOf(jev?.askKind) ?? config.askKind,
    maxCharsPerPost: valueOf(jev?.maxCharsPerPost) ?? config.maxCharsPerPost,
    maxPostsPerRequest: valueOf(jev?.maxPostsPerRequest) ?? config.maxPostsPerRequest,
    maxCharsPerRequest: valueOf(jev?.maxCharsPerRequest) ?? config.maxCharsPerRequest,
  };
}

export function planSelection(source: Source, settings: SelectionSettings, askAgain = false): Plan {
  const rows = db.selectionPostRows(source.selectionId);
  const jev = requestSettings(source, settings);
  const brief = settings.criteria;
  const asks = !sameQuestion(source.start.settings, settings) || (askAgain && rows.some(unanswered));
  if (!asks) {
    return { posts: judge(source, rows, settings), asks, toAsk: [], reused: 0, refusedBefore: 0, brief, jev, why: null };
  }

  const context = askedNow({ brief, model: jev.model, askKind: jev.askKind, maxCharsPerPost: jev.maxCharsPerPost });
  const texts = db.postTexts(source.collectionId);
  const answers = storedAnswers(source, context, texts);
  const toAsk: PostToAsk[] = [];
  let reused = 0;
  let refusedBefore = 0;
  const posts = rows.map((row): JudgedPost => {
    let verdict: JevVerdict | null = null;
    if (row.prefilter === 'keep') {
      const answer = answers.get(row.postId);
      if (answer) {
        reused++;
        verdict = { ...answer, ...applyThresholds(answer, settings) };
      } else {
        const post = texts.get(row.postId)!;
        toAsk.push({ key: String(row.postId), postId: row.postId, channel: post.channel, text: post.text });
        if (row.jev?.reason === 'jev_refusal') refusedBefore++;
      }
    }
    const kept = row.prefilter !== 'drop' && verdict?.keep === true;
    return { ...row, verdict, kept, withoutAnswer: row.prefilter !== 'drop' && !verdict };
  });
  const unrecorded = recordedContext(source.snapshot) === null && !source.jevOff && toAsk.length > 0;
  return {
    posts,
    asks,
    toAsk,
    reused,
    refusedBefore,
    brief,
    jev,
    why: unrecorded
      ? 'The selection you started from didn’t record everything Jev was asked (its criteria, model or text limit), so its answers can’t be trusted to answer the same question, and none of them are used.'
      : null,
  };
}

/**
 * The answers of the collection's selections that answer the question of `context`, by post. The
 * source's come first, then the newest. A refusal or a failed request is no answer.
 */
function storedAnswers(
  source: Source,
  context: AskContext,
  texts: Map<number, { channel: string; text: string }>,
): Map<number, JevVerdict> {
  const ids: Id[] = [source.selectionId, ...db.selectionIdsOfCollection(source.collectionId).filter((id) => id !== source.selectionId)];
  const wanted = new Map<number, string>();
  const question = (postId: number) => {
    let q = wanted.get(postId);
    if (q === undefined) wanted.set(postId, (q = questionOf(texts.get(postId)!, context)));
    return q;
  };
  const same = questionOf({ channel: '', text: '' }, context);
  const answers = new Map<number, JevVerdict>();
  for (const id of ids) {
    const theirs = recordedContext(db.selectionSnapshot(id));
    // The parts that don't depend on the post are compared once; a selection that asked otherwise is skipped.
    if (!theirs || questionOf({ channel: '', text: '' }, theirs) !== same) continue;
    for (const row of db.selectionPostRows(id)) {
      if (!row.jev || row.prefilter !== 'keep' || isWithoutAnswer(row.jev.reason) || answers.has(row.postId)) continue;
      if (questionOf(texts.get(row.postId)!, theirs) === question(row.postId)) answers.set(row.postId, row.jev);
    }
  }
  return answers;
}
