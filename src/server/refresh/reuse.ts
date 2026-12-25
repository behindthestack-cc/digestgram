// The walk of a refresh asks Jev only what nobody has asked: stored answers to the same text and the
// same question are taken. The plain walk never looks at stored answers.

import * as db from '../db.js';
import { getDb } from '../db.js';
import { collectionsWhoseAnswersCount } from '../db/merged.js';
import { applyThresholds, classifyWithJev, DROPPED_KINDS, type JevSettings } from '../pipeline/jev.js';
import type { WalkClassify } from '../pipeline/walk.js';
import type { FilterBrief } from '../pipeline/brief.js';
import { askedNow, questionOf, recordedContext } from '../selections/question.js';
import { isWithoutAnswer } from '../../shared/verdicts.js';
import { zeroUsage } from '../llm.js';
import type { Id, JevVerdict } from '../../shared/types.js';

/** Stored answers that answer this question, by channel and message number, with the question they answered. */
function storedAnswers(collectionId: Id, brief: FilterBrief, jev: JevSettings): Map<string, Map<string, JevVerdict>> {
  const context = askedNow({ brief, model: jev.model, askKind: jev.askKind, maxCharsPerPost: jev.maxCharsPerPost });
  const none = { channel: '', text: '' };
  const same = questionOf(none, context);
  const rows = getDb().prepare(
    `SELECT p.channel_tg_id, p.msg_id, p.text, v.jev_json FROM selection_posts v
     JOIN collection_posts p ON p.id = v.post_id WHERE v.selection_id = ? AND v.jev_json IS NOT NULL`,
  );
  const found = new Map<string, Map<string, JevVerdict>>();
  for (const of of collectionsWhoseAnswersCount(collectionId)) {
    for (const id of db.selectionIdsOfCollection(of)) {
      const theirs = recordedContext(db.selectionSnapshot(id));
      if (!theirs || questionOf(none, theirs) !== same) continue;
      for (const row of rows.all(id) as Record<string, unknown>[]) {
        const verdict = JSON.parse(row.jev_json as string) as JevVerdict;
        if (!verdict || isWithoutAnswer(verdict.reason)) continue;
        const key = `${row.channel_tg_id}:${row.msg_id}`;
        const texts = found.get(key) ?? new Map<string, JevVerdict>();
        const question = questionOf({ channel: '', text: row.text as string }, theirs);
        // The nearest collection and the newest selection come first.
        if (!texts.has(question)) texts.set(question, verdict);
        found.set(key, texts);
      }
    }
  }
  return found;
}

export function reusingClassify(job: {
  collectionId: Id;
  selectionId: Id;
  brief: FilterBrief;
  jev: JevSettings;
  selectionVerdict: (verdict: JevVerdict) => JevVerdict;
}): WalkClassify {
  const { collectionId, selectionId, brief, jev, selectionVerdict } = job;
  return async (inputs, callbacks) => {
    const context = askedNow({ brief, model: jev.model, askKind: jev.askKind, maxCharsPerPost: jev.maxCharsPerPost });
    const answers = jev.enabled ? storedAnswers(collectionId, brief, jev) : new Map<string, Map<string, JevVerdict>>();
    const limits = { relevanceThreshold: jev.relevanceThreshold, minSignal: jev.minSignal, dropKinds: DROPPED_KINDS };
    const known = new Map<string, JevVerdict>();
    const toAsk = inputs.filter((input) => {
      const answer = answers.get(input.key)?.get(questionOf({ channel: '', text: input.text }, context));
      if (answer) known.set(input.key, { ...answer, ...applyThresholds(answer, limits) });
      return !answer;
    });
    const store = (verdicts: Map<string, JevVerdict>) => {
      for (const [key, verdict] of verdicts) {
        const [channel, msg] = key.split(':');
        db.setJevVerdict(selectionId, channel!, Number(msg), selectionVerdict(verdict));
      }
    };
    store(known);
    if (toAsk.length === 0) return { verdicts: known, usage: zeroUsage, calls: 0 };
    const outcome = await classifyWithJev(
      toAsk,
      brief,
      {
        onBatch: (info) => {
          // Stored as they come, so that a stopped server loses no answer that was paid for.
          store(info.verdicts);
          callbacks.onBatch(info);
        },
        onBatchError: callbacks.onBatchError,
      },
      jev,
    );
    return { verdicts: new Map([...known, ...outcome.verdicts]), usage: outcome.usage, calls: outcome.calls };
  };
}
