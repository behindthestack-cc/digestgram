// The snapshot a question would get: from the request, the project and the config, read once. The
// start of a question and its estimate both make it here, so that they see the same requests.

import { effectiveEffort } from '../appSettings.js';
import { getConfig } from '../config.js';
import { PART_POSTS } from '../readers/limits.js';
import { recorded, type QuestionSnapshot } from '../snapshot.js';
import { LANGUAGES, type LanguageCode } from '../../shared/languages.js';
import type { Project } from '../../shared/types.js';
import { DEFAULT_INSTRUCTIONS, READER_TEMPERATURE, READER_WORDING } from './prompt.js';
import type { QuestionRequest } from './request.js';

export const QUESTIONS_OWN = 'the language of the question';

export const languageName = (code: string): string => LANGUAGES[code as LanguageCode]?.label ?? QUESTIONS_OWN;

/** The reader that reads when the request names none. */
export function defaultReader(): string {
  const { llm } = getConfig();
  return llm.readerModel || llm.filterModel;
}

export function snapshotFor(request: QuestionRequest, project: Project): QuestionSnapshot {
  const cfg = getConfig();
  return {
    version: 3,
    kind: 'question',
    question: recorded(request.question),
    instructions: recorded(request.instructions?.reader ?? DEFAULT_INSTRUCTIONS),
    columns: recorded(request.columns),
    language: recorded(languageName(request.language ?? (project.settings.language || cfg.digest.language))),
    reasoningEffort: recorded(effectiveEffort(project.settings.reasoningEffort)),
    temperature: recorded(READER_TEMPERATURE),
    models: { reader: recorded(request.models?.reader ?? defaultReader()) },
    limits: { partChars: recorded(request.partChars ?? cfg.analysis.partChars), partPosts: recorded(PART_POSTS) },
    wording: recorded(READER_WORDING),
  };
}
