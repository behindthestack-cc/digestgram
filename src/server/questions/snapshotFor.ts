// The snapshot a question would get: from the request, the project and the config, read once. The
// start of a question and its estimate both make it here, so that they see the same requests.

import { readerEffort, reconcilerEffort } from '../appSettings.js';
import { DEFAULT_INSTRUCTIONS as RECONCILER_INSTRUCTIONS, RECONCILER_TEMPERATURE, RECONCILER_WORDING } from '../reconciler/prompt.js';
import { getConfig } from '../config.js';
import { modelOf, onClaude } from '../models/roles.js';
import { effortSent } from '../../shared/subscription.js';
import { PREFILTER_CODE_RULES } from '../../shared/sameText.js';
import { PART_POSTS } from '../readers/limits.js';
import { recorded, temperatureSent, type QuestionSnapshot } from '../snapshot.js';
import { isLanguageCode, LANGUAGES, type LanguageCode } from '../../shared/languages.js';
import type { Id, Project } from '../../shared/types.js';
import type { PromptRef } from '../../shared/prompts.js';
import { SUPPLIED } from './supplied.js';
import { languageOfMost, mostWrittenIn } from './postsLanguage.js';
import { inTurns } from '../readers/turns.js';
import { amongAsked, chosenPosts, keptOf, languageIn, type KeptSelection } from './posts.js';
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

const languageName = (code: string): string => LANGUAGES[code as LanguageCode]?.label ?? QUESTIONS_OWN;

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
  const { asked } = chosenPosts({ only, commentedIn: commented }, kept.posts);
  return inTurns(languageOfMost(asked.map((p) => p.text)));
}

/** `asked` are the posts that are read, `known` is their language where the caller has found it. */
function answerLanguage(code: string, question: string, asked: ReaderPost[], known?: string | null): string {
  if (!inPostsLanguage(code, question)) return languageName(code);
  const name = known !== undefined ? known : mostWrittenIn(asked.map((p) => p.text));
  return name ? `${name}, ${POSTS_OWN}` : POSTS_OWN;
}

/** The reader that reads when the request names none. */
export const defaultReader = (): string => modelOf('reader');

/** The model a role is asked with: the request's or analysis's own at OpenRouter, the role's Claude model on the subscription. */
const askedModel = (role: 'reader' | 'reconciler', own: string | undefined): string => (onClaude() ? modelOf(role) : (own ?? modelOf(role)));

interface AskedModels {
  reader: string;
  reconciler: string;
}

/**
 * The models of a request, else the defaults of now. Whoever waits for their prices asks this once,
 * before, so that what is priced is what reads: a default can be changed meanwhile.
 */
export const modelsAsked = (named: QuestionRequest['models']): AskedModels => ({
  reader: askedModel('reader', named?.reader),
  reconciler: askedModel('reconciler', named?.reconciler),
});

/** What shapes the reconciler's requests, as it is now, apart from the instructions. */
export function reconcilerNow(model: string | undefined) {
  const { llm, prefilter } = getConfig();
  const asked = askedModel('reconciler', model);
  return {
    model: recorded(asked),
    settings: {
      temperature: temperatureSent(asked, RECONCILER_TEMPERATURE),
      reasoningEffort: recorded(effortSent(asked, reconcilerEffort())),
      inputChars: recorded(llm.writerMaxInputChars),
      maxTokens: recorded(llm.writerMaxTokens),
      nearDistance: recorded(Math.max(0, Math.round((1 - prefilter.nearDuplicateThreshold) * PREFILTER_CODE_RULES.simhashBits))),
      wording: recorded(RECONCILER_WORDING),
    },
  };
}

function versionOf(origins: unknown, comments: unknown): 3 | 4 | 5 {
  if (origins) return 5;
  return comments ? 4 : 3;
}

function reconcilerBlock(request: QuestionRequest, settings: ReturnType<typeof reconcilerNow>['settings']): QuestionSnapshot['reconciler'] {
  return {
    instructions: recorded(request.instructions?.reconciler ?? RECONCILER_INSTRUCTIONS),
    // A model that the Claude subscription replaces isn't one of the user's own.
    ownModel: recorded(!onClaude() && request.models?.reconciler !== undefined),
    ...settings,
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
  const asked = amongAsked({ only, comments }, offered);
  const origins = originsToRecord(selectionId, asked, request.hideOrigin === true);
  return {
    version: versionOf(origins, comments),
    kind: 'question',
    ...(only ? { only } : {}),
    question: recorded(request.question),
    ...(prompt ? { prompt: recorded(prompt) } : {}),
    instructions: recorded(request.instructions?.reader ?? DEFAULT_INSTRUCTIONS),
    columns: recorded(request.columns),
    language: recorded(answerLanguage(languageCode(request, project), request.question, asked, language)),
    reasoningEffort: recorded(effortSent(models.reader, readerEffort())),
    temperature: temperatureSent(models.reader, READER_TEMPERATURE),
    models: { reader: recorded(models.reader), reconciler: reconciler.model },
    limits: { partChars: recorded(request.partChars ?? cfg.analysis.partChars), partPosts: recorded(PART_POSTS) },
    wording: recorded(READER_WORDING),
    ...(comments ? { comments } : {}),
    ...(origins ? { origins } : {}),
    reconciler: reconcilerBlock(request, reconciler.settings),
  };
}
