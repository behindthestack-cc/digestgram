import { z } from 'zod';
import { plannerEffort } from './appSettings.js';
import { modelOf } from './models/roles.js';
import { chatJson, repairFor, UnusableAnswer } from './structuredChat.js';
import { paidUsage, zeroUsage } from './usage.js';
import { channelsForQuestions } from '../shared/silentChannel.js';
import { detectLanguage, isLanguageCode, LANGUAGE_CODES, LANGUAGES, matchLanguageName, type LanguageCode } from '../shared/languages.js';
import {
  INTERVIEW_MAX_ROUNDS,
  ROUND_MAX_QUESTIONS,
  type InterviewSummary,
  type RoundQuestion,
  type RoundRecord,
  type RoundRequest,
  type RoundResponse,
} from '../shared/planner.js';
import { cleaned } from '../shared/brief.js';
import { QUESTION_TARGETS, type InterviewAnswer } from '../shared/types.js';
import { addSpent, spentOf, type Spent } from '../shared/subscription.js';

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
  recommended: z.union([z.string().min(1), z.array(z.string()).min(1).transform((a) => a.join('; '))]),
  target: z.enum(QUESTION_TARGETS),
});

const RoundSchema = z.object({ questions: z.array(QuestionSchema).max(12) });

export const SummarySchema = z.object({
  language: z.enum(LANGUAGE_CODES as [LanguageCode, ...LanguageCode[]]),
  topicStatement: z.string().trim().min(1),
  // Never cut silently: more than five topics are asked about in a pick-and-rank round, and kept when the cap is reached.
  coverage: z.array(z.string().min(1)).default([]),
  sections: z.array(z.string().min(1)).min(3).max(5),
  filterRules: z.array(z.string()).default([]),
  sourceNote: z.string().default(''),
  keywords: z.array(z.string()).default([]),
});

const cleanedList = z.array(z.string()).transform(cleaned);

/**
 * The edited summary of a correction, in the shape the summary editor produces: the brief check
 * only warns, so any number of sections and coverage topics is accepted (blank rows are dropped).
 */
export const EditedSummarySchema = z.object({
  language: z.enum(LANGUAGE_CODES as [LanguageCode, ...LanguageCode[]]),
  topicStatement: z.string(),
  coverage: cleanedList,
  sections: cleanedList,
  filterRules: cleanedList,
  sourceNote: z.string(),
  keywords: cleanedList,
});

// The brief check's rules, as the planner is told them: it writes fields that pass the check.
const BRIEF_CHECK_RULES = [
  'The brief check warns about: mixed languages in one field, more than five coverage topics, vague words ("important", "interesting", "various", "verified", "verifiable"), writing instructions ("write concisely", a tone or a style), and time spans ("last week", "past 24 hours").',
  'A filter rule must name something visible in a single post, for example "Drop posts that repeat a claim without naming any source". Never write a rule about a property the filters cannot check, such as whether a claim is verified or verifiable.',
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
  'Round 1 opens with the digest language question (target "settings.language", kind "choice"), phrased in the language of the description.',
  'When the input has "mustOpenWith", this round must open with those questions: the server asks for them. Keep each one\'s id, kind, target and recommended answer, and phrase its question in the language of the description. Do not ask them twice.',
  'Never ask how often the digest runs; the schedule is set elsewhere.',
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
    'When the input has "currentSummary", the user has edited that summary and the correction applies to it: change only what the correction touches and keep every other field exactly as it is.',
    'A "correction" is the user\'s "Not quite: ..." on the previous summary. Follow it over the answers.',
    'Fields: "language" (the code of the digest language), "topicStatement", "coverage", "sections", "filterRules", "sourceNote" and "keywords" (4-8 search terms).',
    '"topicStatement" is one sentence on what the digest is about. Never how to write it, and never a perspective or stance to take: where the sources stand belongs in the source note, stated as a fact.',
    '"coverage" is a ranked list of concrete subjects, most important first, never categories so broad they cover everything (not "Politics" but "Renewal of the supreme court"). Keep what the interview settled; do not drop topics yourself.',
    '"sections" are three to five short, concrete, non-overlapping headings named after this bubble\'s own subjects (for example "Presos políticos", "Economía y deuda"), never generic labels such as "What happened" or "Signals".',
    '"sourceNote" is one or two sentences of fact about who the channels are, written from the lookup; never a writing instruction.',
    `Write every filter rule in drop-rule form, starting with "${LANGUAGES[language].dropPhrase}". Rewrite every own answer for a "brief.filterRules" question into that form, so the user sees it rewritten in the summary.`,
    ...BRIEF_CHECK_RULES,
    'Never put the time window, the depth or the caps in the brief.',
    'Answer with JSON only: {"language":"...","topicStatement":"...","coverage":["..."],"sections":["..."],"filterRules":["..."],"sourceNote":"...","keywords":["..."]}',
  ].join('\n');

// ------------------------------------------------------------------ helpers

const realRounds = (rounds: RoundRecord[]) => rounds.filter((r) => r.correction === undefined || r.questions.length > 0);

/** Fills every unanswered question with its recommended answer. */
function settle(rounds: RoundRecord[]): RoundRecord[] {
  return realRounds(rounds).map((r, i) => {
    // "Doesn't matter" takes the recommended answer.
    const answers = r.answers.map((a) => {
      const q = a.how === 'doesnt_matter' ? r.questions.find((x) => x.id === a.questionId) : undefined;
      return q ? { ...a, answer: q.recommended } : a;
    });
    for (const q of r.questions) {
      if (answers.some((a) => a.questionId === q.id)) continue;
      answers.push({ questionId: q.id, question: q.question, answer: q.recommended, round: i + 1, how: 'recommended', target: q.target });
    }
    return { ...r, answers };
  });
}

/** The items of a list answer: one per line, or joined by "; " (a multi answer). */
const items = (text: string): string[] => text.split(/\n|; /).map((l) => l.trim()).filter(Boolean);

/** The language to recommend: the description's and the lookup excerpts'. */
function detectedLanguage(req: RoundRequest): LanguageCode {
  return detectLanguage([req.description, ...channelsForQuestions(req.lookup.channels).flatMap((c) => c.excerpts)].join('\n'));
}

/** The language an answer names: a table code, or (for an own answer) exactly one language name. */
function answeredLanguage(a: InterviewAnswer): LanguageCode | null {
  const text = a.answer.trim().toLowerCase();
  if (isLanguageCode(text)) return text;
  if (a.how === 'own') {
    const m = matchLanguageName(a.answer);
    if (m.status === 'match') return m.code;
  }
  return null;
}

const languageAnswers = (rounds: RoundRecord[]) => rounds.flatMap((r) => r.answers).filter((a) => a.target === 'settings.language');

/** The language the answers settled, latest first; the detector's guess when none did. */
function languageHint(req: RoundRequest, rounds: RoundRecord[]): LanguageCode {
  for (const a of languageAnswers(rounds).reverse()) {
    const code = answeredLanguage(a);
    if (code) return code;
  }
  return detectedLanguage(req);
}

/** The latest language answer when it is an own answer that names none or several languages. */
function unclearLanguageAnswer(rounds: RoundRecord[]): InterviewAnswer | null {
  const last = languageAnswers(rounds).at(-1);
  return last && last.how === 'own' && answeredLanguage(last) === null ? last : null;
}

/**
 * Every coverage topic the answers name. A pick-and-rank answer replaces what came before it;
 * coverage answered after it is added. `settled` is true while nothing was answered after the pick.
 */
function coverageTopics(rounds: RoundRecord[]): { topics: string[]; settled: boolean } {
  const answers = rounds.flatMap((r) => r.answers).filter((a) => a.target === 'brief.coverage');
  const pickAt = answers.map((a) => a.questionId).lastIndexOf(COVERAGE_PICK_ID);
  const from = pickAt >= 0 ? pickAt : 0;
  return { topics: [...new Set(answers.slice(from).flatMap((a) => items(a.answer)))], settled: pickAt >= 0 && pickAt === answers.length - 1 };
}

const COVERAGE_PICK_ID = 'coverage_pick';
const LANGUAGE_CONFIRM_ID = 'language_confirm';

/** Questions that must open the next round: a language to confirm, a coverage to cut down to five. */
function followUps(req: RoundRequest, rounds: RoundRecord[]): RoundQuestion[] {
  const out: RoundQuestion[] = [];
  const unclear = unclearLanguageAnswer(rounds);
  if (unclear) {
    const m = matchLanguageName(unclear.answer);
    const guess = m.status === 'ambiguous' ? m.codes[0]! : detectedLanguage(req);
    out.push({
      id: LANGUAGE_CONFIRM_ID,
      question: `I read this as ${LANGUAGES[guess].label} ("${guess}") from your answer "${unclear.answer.trim()}", correct? Pick the digest language.`,
      kind: 'choice',
      options: LANGUAGE_CODES,
      recommended: guess,
      target: 'settings.language',
    });
  }
  const { topics, settled } = coverageTopics(rounds);
  if (!settled && topics.length > 5) {
    out.push({
      id: COVERAGE_PICK_ID,
      question: `Your answers name ${topics.length} topics, and the digest covers five at most. Pick and rank five, most important first, one per line.`,
      kind: 'text',
      recommended: topics.slice(0, 5).join('\n'),
      target: 'brief.coverage',
    });
  }
  return out;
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
  channels: channelsForQuestions(req.lookup.channels).map((c) => ({ title: c.title, username: c.username, participants: c.participants, about: c.about, excerpts: c.excerpts })),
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
    // The description only (#52): the planner-less fallback does not read the lookup's excerpts.
    languageQuestion(detectLanguage(req.description)),
    { id: 'coverage', question: 'Which topics should the digest cover? One per line, most important first.', kind: 'text', recommended: '', target: 'brief.coverage' },
    { id: 'filter_rules', question: 'What should the digest drop? One per line.', kind: 'text', recommended: '', target: 'brief.filterRules' },
  ];
}

/**
 * The recommended answer a question may carry. A language recommendation must be a table code; a
 * choice or multi recommendation must be among the options (a multi keeps the options it names).
 * Anything else is no recommendation, because the wizard could not show it prefilled.
 */
function recommendation(q: z.output<typeof QuestionSchema>): string {
  if (q.target === 'settings.language') return isLanguageCode(q.recommended.trim().toLowerCase()) ? q.recommended : '';
  if (q.kind === 'text' || !q.options?.length) return q.recommended;
  const options = new Set(q.options);
  const named = q.kind === 'choice' ? (options.has(q.recommended) ? [q.recommended] : []) : items(q.recommended).filter((x) => options.has(x));
  return named.join('; ');
}

async function askRound(req: RoundRequest, rounds: RoundRecord[], lead: RoundQuestion[]): Promise<Spent & { questions: RoundQuestion[]; model: string }> {
  const number = rounds.length + 1;
  const user = JSON.stringify(
    {
      description: req.description,
      lookup: lookupFacts(req),
      round: number,
      previousRounds: answersView(rounds),
      ...(lead.length ? { mustOpenWith: lead.map((l) => ({ id: l.id, kind: l.kind, target: l.target, recommended: l.recommended, meaning: l.question })) } : {}),
    },
    null,
    1,
  );
  const res = await chatJson(
    {
      model: modelOf('planner'),
      reasoningEffort: plannerEffort(),
      system: ROUND_SYSTEM,
      user,
      temperature: 0.3,
    },
    RoundSchema,
    { repair: repairFor(user) },
  );
  if (!res.ok) throw new UnusableAnswer(res.kind === 'schema' ? 'The planner returned an invalid round.' : res.message, res.usage);
  let questions: RoundQuestion[] = res.data.questions.map((q) => ({
    id: q.id,
    question: q.question,
    ...(q.why ? { why: q.why } : {}),
    kind: q.kind,
    ...(q.options ? { options: q.options } : {}),
    ...(q.placeholder ? { placeholder: q.placeholder } : {}),
    // A recommended language that is not a table code is no recommendation at all.
    recommended: recommendation(q),
    target: q.target,
  }));
  if (lead.length) {
    // The planner phrases the follow-up in the description's language; the server keeps the structure,
    // and its own English wording stands only when the planner left the question out.
    const used = new Set<RoundQuestion>();
    const opening = lead.map((l) => {
      const phrased = questions.find((x) => !used.has(x) && (x.id === l.id || (l.target === 'settings.language' && x.target === 'settings.language')));
      if (phrased) used.add(phrased);
      return phrased ? { ...l, question: phrased.question, ...(phrased.why ? { why: phrased.why } : {}) } : l;
    });
    questions = [...opening, ...questions.filter((x) => !used.has(x) && !(x.target === 'settings.language' && lead.some((l) => l.target === 'settings.language')))];
  } else if (number === 1) {
    const modelLang = res.data.questions.find((q) => q.target === 'settings.language');
    questions = [languageQuestion(detectedLanguage(req), modelLang), ...questions.filter((q) => q.target !== 'settings.language')];
  }
  return { questions: questions.slice(0, ROUND_MAX_QUESTIONS), ...spentOf(res.usage), model: res.model };
}

// ------------------------------------------------------------------ the summary

/** The summary without the planner: description, and the coverage and filter rules from the answers. */
function deterministicSummary(req: RoundRequest, rounds: RoundRecord[]): InterviewSummary {
  const answers: InterviewAnswer[] = rounds.flatMap((r) => r.answers);
  const of = (target: string) => answers.filter((a) => a.target === target).flatMap((a) => items(a.answer));
  return {
    language: languageHint(req, rounds),
    topicStatement: req.description,
    coverage: coverageTopics(rounds).topics,
    sections: [],
    filterRules: of('brief.filterRules'),
    sourceNote: '',
    keywords: req.lookup.keywords,
  };
}

/** What a summary call adds to the interview: the correction text, the cost already spent, and the edited summary a correction starts from. */
interface SummaryOptions {
  correction?: string;
  spent?: Spent;
  current?: InterviewSummary;
}

async function summarize(req: RoundRequest, rounds: RoundRecord[], { correction, spent = { costUsd: 0 }, current }: SummaryOptions = {}): Promise<RoundResponse> {
  let total = spent;
  const fallback = (): RoundResponse => ({ done: true, summary: current ?? deterministicSummary(req, rounds), ...total, model: null, builtWithoutPlanner: true });
  if (req.lookup.model === null) return fallback();
  const language = current?.language ?? languageHint(req, rounds);
  try {
    const user = JSON.stringify(
      {
        description: req.description,
        lookup: lookupFacts(req),
        interview: answersView(rounds),
        digestLanguage: language,
        ...(current ? { currentSummary: current } : {}),
        ...(correction ? { correction: `Not quite: ${correction}` } : {}),
      },
      null,
      1,
    );
    const res = await chatJson(
      { model: modelOf('planner'), reasoningEffort: plannerEffort(), system: summarySystem(language), user, temperature: 0.2 },
      SummarySchema,
      { repair: repairFor(user) },
    );
    total = addSpent(total, res.usage);
    if (!res.ok) throw new Error(res.kind === 'schema' ? 'invalid summary JSON' : res.message);
    const { keywords, ...rest } = res.data;
    const settled = languageAnswers(rounds).some((a) => answeredLanguage(a));
    return {
      done: true,
      summary: { ...rest, ...(settled && !current ? { language } : {}), keywords: keywords.length ? keywords : req.lookup.keywords },
      ...total,
      model: res.model,
      builtWithoutPlanner: false,
    };
  } catch (err) {
    total = addSpent(total, paidUsage(err) ?? zeroUsage);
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
    return summarize(req, rounds, { correction: text, current: req.summary });
  }
  if (req.action === 'good_enough') return summarize(req, rounds);
  if (rounds.length >= INTERVIEW_MAX_ROUNDS) return summarize(req, rounds);

  const lead = followUps(req, rounds);

  if (req.lookup.model === null) {
    // The planner was unreachable for the lookup: one simple round, then a summary from the answers.
    if (rounds.length === 0) return { done: false, round: 1, questions: staticRound(req), costUsd: 0, model: null };
    if (lead.length) return { done: false, round: rounds.length + 1, questions: lead, costUsd: 0, model: null };
    return summarize(req, rounds);
  }

  const next = await askRound(req, rounds, lead);
  if (next.questions.length === 0 && rounds.length >= 1) return summarize(req, rounds, { spent: spentOf(next) });
  return { done: false, round: rounds.length + 1, questions: next.questions, ...spentOf(next), model: next.model };
}
