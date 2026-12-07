import { z } from 'zod';
import { plannerEffort } from './appSettings.js';
import { getConfig } from './config.js';
import { chatJson } from './structuredChat.js';
import { detectLanguage, LANGUAGE_CODES, LANGUAGES, type LanguageCode } from '../shared/languages.js';
import {
  INTERVIEW_MAX_ROUNDS,
  ROUND_MAX_QUESTIONS,
  type InterviewSummary,
  type RoundQuestion,
  type RoundRecord,
  type RoundRequest,
  type RoundResponse,
} from '../shared/planner.js';
import { QUESTION_TARGETS, type InterviewAnswer } from '../shared/types.js';

/**
 * The interview: one stateless call per round. The client sends everything so far; the planner
 * answers with the next round, or with the interview summary once the interview ends (four rounds,
 * "Good enough", or the one correction round).
 */

/** A request that cannot be served (a second correction round, a correction without text). */
export class InterviewRequestError extends Error {}

const QuestionSchema = z.object({
  id: z.string().min(1),
  question: z.string().min(1),
  why: z.string().optional(),
  kind: z.enum(['text', 'choice', 'multi']).default('text'),
  options: z.array(z.string()).optional(),
  placeholder: z.string().optional(),
  recommended: z.union([z.string(), z.array(z.string()).transform((a) => a.join('; '))]).default(''),
  target: z.enum(QUESTION_TARGETS),
});

const RoundSchema = z.object({ questions: z.array(QuestionSchema).max(12) });

const list = (max: number) =>
  z.preprocess((v) => (Array.isArray(v) ? v.slice(0, max) : v), z.array(z.string().min(1)).max(max));

const SummarySchema = z.object({
  language: z.enum(LANGUAGE_CODES as [LanguageCode, ...LanguageCode[]]),
  topicStatement: z.string().trim().min(1),
  coverage: list(5).default([]),
  sections: z.array(z.string().min(1)).min(3).max(5),
  filterRules: z.array(z.string()).default([]),
  sourceNote: z.string().default(''),
  keywords: z.array(z.string()).default([]),
});

// The brief check's rules, as the planner is told them: it writes fields that pass the check.
const BRIEF_CHECK_RULES = [
  'The brief check warns about: mixed languages in one field, more than five coverage topics, vague words ("important", "interesting", "various"), writing instructions ("write concisely", a tone or a style), and time spans ("last week", "past 24 hours").',
  'Write brief fields that raise none of these warnings.',
];

const ROUND_SYSTEM = [
  'You interview someone about a Telegram "bubble" (a cluster of channels with overlapping audiences) to settle what its digest should be.',
  'Facts are your job, decisions are the user\'s: use the lookup for facts and ask only decisions, never something the lookup already tells you.',
  `Ask at most ${ROUND_MAX_QUESTIONS} questions per round, and only questions whose prerequisites are settled: never ask what depends on an answer the user has not given yet. Ask nothing that earlier rounds already settled.`,
  'Every question has a kind ("text", "choice" or "multi"), a recommended answer (for "multi", the recommended options joined by "; "), and a target: where its answer goes.',
  `Targets: ${QUESTION_TARGETS.map((t) => `"${t}"`).join(', ')}. "context" shapes the brief without filling one field. Use no other target.`,
  'Answers carry how they were given. An own answer outranks the options; follow it up in this round when it is unclear, and do not guess what the user meant. A "doesnt_matter" answer takes the recommended answer: never follow it up.',
  'Read the previous round\'s note: it is what the questions missed. Cover it in this round.',
  'Write questions, options and recommended answers in the language of the description.',
  'Never ask about the time window, the lookback, the depth of the walk, posts per channel, channel caps or reasoning effort. The planner writes the source note itself, so never ask for it.',
  'For "settings.language" the recommended answer is a language code. For "brief.filterRules" ask what to drop; the rules are written later as "Drop posts that ...".',
  ...BRIEF_CHECK_RULES,
  'If nothing is left to settle, answer with no questions.',
  'Answer with JSON only: {"questions":[{"id":"short_id","question":"...","why":"one short sentence","kind":"text|choice|multi","options":["only for choice/multi"],"placeholder":"only for text","recommended":"...","target":"..."}]}',
].join('\n');

const summarySystem = (language: LanguageCode): string =>
  [
    'You turn a finished interview about a Telegram "bubble" into the brief that the digest filters and writer will be given.',
    `The digest language is ${LANGUAGES[language].label} (code "${language}"). Write the topic statement, coverage, sections, filter rules and source note in it. Keywords are the exception: they are Telegram search terms, in the language the channels post in.`,
    'Answers carry how they were given: an own answer outranks the options. Use the interview answers and the round notes; the facts come from the lookup.',
    'Fields: "language" (the code of the digest language), "topicStatement" (one sentence), "coverage" (at most five topics, ranked, most important first), "sections" (three to five headings, in order), "filterRules", "sourceNote" (one or two sentences of fact about who the channels are, written from the lookup; never a writing instruction) and "keywords" (4-8 search terms).',
    `Write every filter rule in drop-rule form, starting with "${LANGUAGES[language].dropPhrase}". Rewrite the user's own exclusions into that form.`,
    ...BRIEF_CHECK_RULES,
    'Never put the time window, the depth or the caps in the brief.',
    'Answer with JSON only: {"language":"...","topicStatement":"...","coverage":["..."],"sections":["..."],"filterRules":["..."],"sourceNote":"...","keywords":["..."]}',
  ].join('\n');

const repair = { rounds: 1, prompt: () => 'Your answer was not valid JSON of the requested shape. Return corrected JSON only.' };

// ------------------------------------------------------------------ helpers

const realRounds = (rounds: RoundRecord[]) => rounds.filter((r) => r.correction === undefined || r.questions.length > 0);

/** Fills every unanswered question with its recommended answer. */
function settle(rounds: RoundRecord[]): RoundRecord[] {
  return realRounds(rounds).map((r, i) => {
    const answers = [...r.answers];
    for (const q of r.questions) {
      if (answers.some((a) => a.questionId === q.id)) continue;
      answers.push({ questionId: q.id, question: q.question, answer: q.recommended, round: i + 1, how: 'recommended', target: q.target });
    }
    return { ...r, answers };
  });
}

const lines = (text: string): string[] => text.split('\n').map((l) => l.trim()).filter(Boolean);

/** The language to recommend: the description's and the lookup excerpts'. */
function detectedLanguage(req: RoundRequest): LanguageCode {
  return detectLanguage([req.description, ...req.lookup.channels.flatMap((c) => c.excerpts)].join('\n'));
}

function languageHint(rounds: RoundRecord[], req: RoundRequest): LanguageCode {
  const given = rounds.flatMap((r) => r.answers).find((a) => a.target === 'settings.language')?.answer.trim().toLowerCase();
  return given && (LANGUAGE_CODES as string[]).includes(given) ? (given as LanguageCode) : detectedLanguage(req);
}

function languageQuestion(language: LanguageCode, model?: z.output<typeof QuestionSchema>): RoundQuestion {
  return {
    id: model?.id ?? 'language',
    question: model?.question ?? 'Which language should the digest be written in?',
    ...(model?.why ? { why: model.why } : {}),
    kind: 'choice',
    options: LANGUAGE_CODES,
    recommended: language,
    target: 'settings.language',
  };
}

const lookupFacts = (req: RoundRequest) => ({
  keywords: req.lookup.keywords,
  factSheet: req.lookup.factSheet,
  channels: req.lookup.channels.map((c) => ({ title: c.title, username: c.username, participants: c.participants, about: c.about, excerpts: c.excerpts })),
});

const answersView = (rounds: RoundRecord[]) =>
  rounds.map((r, i) => ({
    round: i + 1,
    answers: r.answers.map((a) => ({ question: a.question, answer: a.answer, how: a.how ?? 'own', target: a.target ?? 'context' })),
    note: r.note,
  }));

// ------------------------------------------------------------------ the round

function staticRound(req: RoundRequest): RoundQuestion[] {
  return [
    languageQuestion(detectedLanguage(req)),
    { id: 'coverage', question: 'Which topics should the digest cover? One per line, most important first.', kind: 'text', recommended: '', target: 'brief.coverage' },
    { id: 'filter_rules', question: 'What should the digest drop? One per line.', kind: 'text', recommended: '', target: 'brief.filterRules' },
  ];
}

async function askRound(req: RoundRequest, rounds: RoundRecord[]): Promise<{ questions: RoundQuestion[]; costUsd: number; model: string }> {
  const number = rounds.length + 1;
  const res = await chatJson(
    {
      model: getConfig().llm.plannerModel,
      reasoningEffort: plannerEffort(),
      system: ROUND_SYSTEM,
      user: JSON.stringify({ description: req.description, lookup: lookupFacts(req), round: number, previousRounds: answersView(rounds) }, null, 1),
      temperature: 0.3,
    },
    RoundSchema,
    { repair },
  );
  if (!res.ok) throw new Error(res.kind === 'schema' ? 'The planner returned an invalid round.' : res.message);
  let questions: RoundQuestion[] = res.data.questions.map((q) => ({
    id: q.id,
    question: q.question,
    ...(q.why ? { why: q.why } : {}),
    kind: q.kind,
    ...(q.options ? { options: q.options } : {}),
    ...(q.placeholder ? { placeholder: q.placeholder } : {}),
    recommended: q.recommended,
    target: q.target,
  }));
  if (number === 1) {
    const modelLang = res.data.questions.find((q) => q.target === 'settings.language');
    questions = [languageQuestion(detectedLanguage(req), modelLang), ...questions.filter((q) => q.target !== 'settings.language')];
  }
  return { questions: questions.slice(0, ROUND_MAX_QUESTIONS), costUsd: res.usage.costUsd, model: res.model };
}

// ------------------------------------------------------------------ the summary

/** The summary without the planner: description, and the coverage and filter rules from the answers. */
function deterministicSummary(req: RoundRequest, rounds: RoundRecord[]): InterviewSummary {
  const answers: InterviewAnswer[] = rounds.flatMap((r) => r.answers);
  const of = (target: string) => answers.filter((a) => a.target === target && a.how !== 'doesnt_matter').flatMap((a) => lines(a.answer));
  return {
    language: languageHint(rounds, req),
    topicStatement: req.description,
    coverage: of('brief.coverage').slice(0, 5),
    sections: [],
    filterRules: of('brief.filterRules'),
    sourceNote: '',
    keywords: req.lookup.keywords,
  };
}

async function summarize(req: RoundRequest, rounds: RoundRecord[], correction?: string, spent = 0): Promise<RoundResponse> {
  const fallback = (): RoundResponse => ({ done: true, summary: deterministicSummary(req, rounds), costUsd: spent, model: null, builtWithoutPlanner: true });
  if (req.lookup.model === null) return fallback();
  const language = languageHint(rounds, req);
  try {
    const res = await chatJson(
      {
        model: getConfig().llm.plannerModel,
        reasoningEffort: plannerEffort(),
        system: summarySystem(language),
        user: JSON.stringify(
          {
            description: req.description,
            lookup: lookupFacts(req),
            interview: answersView(rounds),
            digestLanguage: language,
            ...(correction ? { correction: `Not quite: ${correction}` } : {}),
          },
          null,
          1,
        ),
        temperature: 0.2,
      },
      SummarySchema,
      { repair },
    );
    const cost = spent + res.usage.costUsd;
    if (!res.ok) throw new Error(res.kind === 'schema' ? 'invalid summary JSON' : res.message);
    const { keywords, ...rest } = res.data;
    return {
      done: true,
      summary: { ...rest, keywords: keywords.length ? keywords : req.lookup.keywords },
      costUsd: cost,
      model: res.model,
      builtWithoutPlanner: false,
    };
  } catch (err) {
    console.warn('[planner] summary fell back:', (err as Error).message);
    return fallback();
  }
}

// ------------------------------------------------------------------ entry point

export async function runInterviewRound(req: RoundRequest): Promise<RoundResponse> {
  const rounds = settle(req.rounds);

  if (req.action === 'correct') {
    const text = req.correction?.trim();
    if (!text) throw new InterviewRequestError('Say what is not quite right.');
    if (req.rounds.some((r) => r.correction !== undefined)) throw new InterviewRequestError('The correction round was already used.');
    return summarize(req, rounds, text);
  }
  if (req.action === 'good_enough') return summarize(req, rounds);
  if (rounds.length >= INTERVIEW_MAX_ROUNDS) return summarize(req, rounds);

  if (req.lookup.model === null) {
    // The planner was unreachable for the lookup: one simple round, then a summary from the answers.
    if (rounds.length >= 1) return summarize(req, rounds);
    return { done: false, round: 1, questions: staticRound(req), costUsd: 0, model: null };
  }

  const next = await askRound(req, rounds);
  if (next.questions.length === 0 && rounds.length >= 1) return summarize(req, rounds, undefined, next.costUsd);
  return { done: false, round: rounds.length + 1, questions: next.questions, costUsd: next.costUsd, model: next.model };
}
