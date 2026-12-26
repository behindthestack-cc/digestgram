// The snapshot a question would get: from the request, the project and the config, read once. The
// start of a question and its estimate both make it here, so that they see the same requests.

import { readerEffort, reconcilerEffort } from '../appSettings.js';
import { DEFAULT_INSTRUCTIONS as RECONCILER_INSTRUCTIONS, RECONCILER_TEMPERATURE, RECONCILER_WORDING } from '../reconciler/prompt.js';
import { getConfig } from '../config.js';
import { PREFILTER_CODE_RULES } from '../pipeline/prefilter.js';
import { PART_POSTS } from '../readers/limits.js';
import { recorded, type CommentsAsked, type QuestionSnapshot } from '../snapshot.js';
import { isLanguageCode, LANGUAGES, type LanguageCode } from '../../shared/languages.js';
import type { Id, Project } from '../../shared/types.js';
import type { PromptRef } from '../../shared/prompts.js';
import { SUPPLIED } from './supplied.js';
import { keptOf, languageIn, postsLanguage, type KeptSelection } from './estimateKept.js';
import { languageOfMost, mostWrittenIn } from './postsLanguage.js';
import { inTurns } from '../readers/turns.js';
import { amongAsked, withComments } from './posts.js';
import { originsToRecord } from './origins.js';
import type { ReaderPost } from '../readers/split.js';
import { commentsAsked } from './commentsAsked.js';
import type { OnlyPosts } from '../../shared/madeFrom.js';
import { DEFAULT_INSTRUCTIONS, READER_TEMPERATURE, READER_WORDING } from './prompt.js';
import type { QuestionRequest } from './request.js';

export const QUESTIONS_OWN = 'the language of the question';

/**
 * The supplied questions are written in English, so “the language of the question” would always be
 * English. Where the project says `auto`, their answer is in the posts' language instead. Its name
 * stands before this where the code can tell it.
 */
export const POSTS_OWN = 'the language most of the posts are written in';

export const languageName = (code: string): string => LANGUAGES[code as LanguageCode]?.label ?? QUESTIONS_OWN;

/** Whether the answer is in the posts' language, which takes a look at all of them. */
const inPostsLanguage = (code: string, question: string): boolean => !isLanguageCode(code) && SUPPLIED.some((s) => s.values.question === question.trim());

const languageCode = (request: QuestionRequest, project: Project): string => request.language ?? (project.settings.language || getConfig().digest.language);

/**
 * The posts' language for `snapshotFor`, found in turns, of the posts that are read; undefined where
 * the answer's language isn't theirs, for it takes long.
 */
export async function askedPostsLanguage(request: QuestionRequest, project: Project, kept: KeptSelection, only?: OnlyPosts): Promise<string | null | undefined> {
  if (!inPostsLanguage(languageCode(request, project), request.question)) return undefined;
  const commented = request.comments?.onlyPosts ? request.comments.set : null;
  if (!only && !commented) return languageIn(kept);
  const offered = amongAsked({ only }, kept.posts);
  const posts = commented ? withComments(commented, offered) : offered;
  return inTurns(languageOfMost(posts.map((p) => p.text)));
}

/** `known` is the posts' language where the caller has found it. */
function answerLanguage(code: string, question: string, selectionId: Id, only?: OnlyPosts, comments?: CommentsAsked, known?: string | null): string {
  if (!inPostsLanguage(code, question)) return languageName(code);
  // Of the posts that are read: where only some are, not those of the whole selection.
  const name =
    known !== undefined
      ? known
      : only || comments?.only
        ? mostWrittenIn(amongAsked({ only, comments }, keptOf(selectionId).posts).map((p) => p.text))
        : postsLanguage(selectionId);
  return name ? `${name}, ${POSTS_OWN}` : POSTS_OWN;
}

/** The reader that reads when the request names none. */
export function defaultReader(): string {
  const { llm } = getConfig();
  return llm.readerModel || llm.filterModel;
}

/** The model that writes the answer when the request names none. */
export function defaultReconciler(): string {
  const { llm } = getConfig();
  return llm.reconcilerModel || llm.writerModel;
}

export interface AskedModels {
  reader: string;
  reconciler: string;
}

/**
 * The models of a request, else the defaults of now. Whoever waits for their prices asks this once,
 * before, so that what is priced is what reads: a default can be changed meanwhile.
 */
export const modelsAsked = (named: QuestionRequest['models']): AskedModels => ({
  reader: named?.reader ?? defaultReader(),
  reconciler: named?.reconciler ?? defaultReconciler(),
});

/** What shapes the reconciler's requests, as it is now, apart from the instructions. */
export function reconcilerNow(model: string | undefined) {
  const { llm, prefilter } = getConfig();
  return {
    model: recorded(model ?? defaultReconciler()),
    settings: {
      temperature: recorded(RECONCILER_TEMPERATURE),
      reasoningEffort: recorded(reconcilerEffort()),
      inputChars: recorded(llm.writerMaxInputChars),
      maxTokens: recorded(llm.writerMaxTokens),
      nearDistance: recorded(Math.max(0, Math.round((1 - prefilter.nearDuplicateThreshold) * PREFILTER_CODE_RULES.simhashBits))),
      wording: recorded(RECONCILER_WORDING),
    },
  };
}

/**
 * `loaded` are the selection's surviving posts with their origins, where the caller has them: all of
 * them, or those of `only`. `language` is what `askedPostsLanguage` found, `models` what `modelsAsked` did.
 */
export function snapshotFor(
  request: QuestionRequest,
  project: Project,
  selectionId: Id,
  prompt: PromptRef | null = null,
  only?: OnlyPosts,
  loaded?: ReaderPost[],
  language?: string | null,
  models: AskedModels = modelsAsked(request.models),
): QuestionSnapshot {
  const cfg = getConfig();
  const reconciler = reconcilerNow(models.reconciler);
  const offered = loaded ?? keptOf(selectionId).posts;
  const comments = request.comments && commentsAsked(request.comments.set, selectionId, only, request.comments.onlyPosts, offered);
  const origins = originsToRecord(selectionId, amongAsked({ only, comments }, offered), request.hideOrigin === true);
  return {
    version: origins ? 5 : comments ? 4 : 3,
    kind: 'question',
    ...(only ? { only } : {}),
    question: recorded(request.question),
    ...(prompt ? { prompt: recorded(prompt) } : {}),
    instructions: recorded(request.instructions?.reader ?? DEFAULT_INSTRUCTIONS),
    columns: recorded(request.columns),
    language: recorded(answerLanguage(languageCode(request, project), request.question, selectionId, only, comments, language)),
    reasoningEffort: recorded(readerEffort()),
    temperature: recorded(READER_TEMPERATURE),
    models: { reader: recorded(models.reader), reconciler: reconciler.model },
    limits: { partChars: recorded(request.partChars ?? cfg.analysis.partChars), partPosts: recorded(PART_POSTS) },
    wording: recorded(READER_WORDING),
    ...(comments ? { comments } : {}),
    ...(origins ? { origins } : {}),
    reconciler: {
      instructions: recorded(request.instructions?.reconciler ?? RECONCILER_INSTRUCTIONS),
      ownModel: recorded(request.models?.reconciler !== undefined),
      ...reconciler.settings,
    },
  };
}
