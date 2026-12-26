// What an analysis was asked with, as the form takes it.

import { getConfig } from '../config.js';
import { analysisSnapshotJson, storedAnalysis } from '../db/questions.js';
import { DEFAULT_INSTRUCTIONS as RECONCILER_INSTRUCTIONS } from '../reconciler/prompt.js';
import { parseQuestionSnapshot } from '../snapshot.js';
import { LANGUAGES, LANGUAGE_CODES } from '../../shared/languages.js';
import type { QuestionFrom } from '../../shared/questionForm.js';
import { valueOf } from '../../shared/snapshotValue.js';
import type { Id } from '../../shared/types.js';
import { DEFAULT_INSTRUCTIONS } from './prompt.js';
import { defaultReader, defaultReconciler, POSTS_OWN, QUESTIONS_OWN } from './snapshotFor.js';

/** Null when the analysis doesn't exist. */
export function fromAnalysis(id: Id): QuestionFrom | null {
  const view = storedAnalysis(id);
  if (!view) return null;
  const snapshot = parseQuestionSnapshot(analysisSnapshotJson(id));
  const languageName = valueOf(snapshot.language) ?? '';
  const code =
    languageName === QUESTIONS_OWN || languageName.endsWith(POSTS_OWN) ? 'auto' : LANGUAGE_CODES.find((c) => LANGUAGES[c].label === languageName);
  const { comments } = snapshot;
  // Where every post had some of the comments, there was nothing to choose.
  const chosen = comments && (comments.only || comments.postsWithComments < view.posts) ? { onlyCommented: Boolean(comments.only) } : {};
  const prompt = snapshot.prompt ? valueOf(snapshot.prompt) : undefined;
  return {
    question: valueOf(snapshot.question) ?? '',
    columns: valueOf(snapshot.columns) ?? [],
    language: code ?? null,
    languageName,
    instructions: {
      reader: valueOf(snapshot.instructions) ?? DEFAULT_INSTRUCTIONS,
      reconciler: valueOf(snapshot.reconciler.instructions) ?? RECONCILER_INSTRUCTIONS,
    },
    models: {
      reader: valueOf(snapshot.models.reader) ?? defaultReader(),
      reconciler: valueOf(snapshot.models.reconciler) ?? defaultReconciler(),
    },
    partChars: valueOf(snapshot.limits.partChars) ?? getConfig().analysis.partChars,
    ...(prompt ? { prompt } : {}),
    ...(comments ? { commentSet: comments.setId, ...chosen } : {}),
    ...(snapshot.origins?.hidden ? { hideOrigin: true } : {}),
  };
}
