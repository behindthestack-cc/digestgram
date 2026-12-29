// What an analysis was asked with, as the form takes it.

import { getConfig } from '../config.js';
import { analysisSnapshotJson, storedAnalysis } from '../db/questions.js';
import { DEFAULT_INSTRUCTIONS as RECONCILER_INSTRUCTIONS } from '../reconciler/prompt.js';
import { parseQuestionSnapshot, type QuestionSnapshot } from '../snapshot.js';
import { LANGUAGES, LANGUAGE_CODES } from '../../shared/languages.js';
import type { QuestionFrom } from '../../shared/questionForm.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { Id } from '../../shared/types.js';
import { DEFAULT_INSTRUCTIONS } from './prompt.js';
import { POSTS_OWN, QUESTIONS_OWN } from './snapshotFor.js';
import { namedModel } from '../models/roles.js';
import { onSubscription } from '../../shared/subscription.js';

/** A form holds only OpenRouter's names: a model of the Claude subscription is no model of the user's own. */
const openRouterName = (id: string | undefined): string | undefined => (id && !onSubscription(id) ? id : undefined);

/** Instructions, models and part size; what a snapshot doesn't know is what would be taken today. */
function askedValues(snapshot: QuestionSnapshot): Pick<QuestionFrom, 'instructions' | 'models' | 'partChars'> {
  return {
    instructions: {
      reader: valueOf(snapshot.instructions) ?? DEFAULT_INSTRUCTIONS,
      reconciler: valueOf(snapshot.reconciler.instructions) ?? RECONCILER_INSTRUCTIONS,
    },
    models: {
      reader: openRouterName(valueOf(snapshot.models.reader)) ?? namedModel('reader'),
      reconciler: openRouterName(valueOf(snapshot.models.reconciler)) ?? namedModel('reconciler'),
    },
    partChars: valueOf(snapshot.limits.partChars) ?? getConfig().analysis.partChars,
  };
}

/** The set whose comments were read, and whether only the posts with some of them were. */
function commentChoice({ comments }: QuestionSnapshot, posts: number): Pick<QuestionFrom, 'commentSet' | 'onlyCommented'> {
  if (!comments) return {};
  // Where every post had some of the comments, there was nothing to choose.
  const chosen = comments.only || comments.postsWithComments < posts ? { onlyCommented: Boolean(comments.only) } : {};
  return { commentSet: comments.setId, ...chosen };
}

/** Null when the analysis doesn't exist. */
export function fromAnalysis(id: Id): QuestionFrom | null {
  const view = storedAnalysis(id);
  if (!view) return null;
  const snapshot = parseQuestionSnapshot(analysisSnapshotJson(id));
  const languageName = valueOf(snapshot.language) ?? '';
  const code =
    languageName === QUESTIONS_OWN || languageName.endsWith(POSTS_OWN) ? 'auto' : LANGUAGE_CODES.find((c) => LANGUAGES[c].label === languageName);
  const prompt = snapshot.prompt ? valueOf(snapshot.prompt) : undefined;
  return {
    question: valueOf(snapshot.question) ?? '',
    columns: valueOf(snapshot.columns) ?? [],
    language: code ?? null,
    languageName,
    ...askedValues(snapshot),
    ...(prompt ? { prompt } : {}),
    ...commentChoice(snapshot, view.posts),
    ...(snapshot.origins?.hidden ? { hideOrigin: true } : {}),
  };
}
