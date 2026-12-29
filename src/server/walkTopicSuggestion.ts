// The planner's offer of a walk topic of its own, asked once the interview summary is there. It is a
// request of its own, so that those of the interview's rounds and summary stay as they are.

import { z } from 'zod';
import { plannerEffort } from './appSettings.js';
import { modelOf } from './models/roles.js';
import { chatJson, repairFor } from './structuredChat.js';
import { paidUsage, zeroUsage } from './usage.js';
import { LANGUAGES, type LanguageCode } from '../shared/languages.js';
import { cleaned } from '../shared/brief.js';
import { channelsForQuestions } from '../shared/silentChannel.js';
import { walkTopicToSave, type WalkTopic, type WalkTopicSuggestion } from '../shared/walkTopic.js';
import type { InterviewSummary, LookupResult } from '../shared/planner.js';
import { spentOf } from '../shared/subscription.js';

const system = (language: LanguageCode): string =>
  [
    'A Telegram "bubble" is a cluster of channels with overlapping audiences. A digest of it keeps the posts about its topic.',
    'Digestgram finds the channels by walking from a few of them to similar ones, and follows the channels whose posts fit the walk topic. A walk topic that is as narrow as the digest misses channels.',
    'Say whether the digest\'s subject is clearly narrower than what the channels of this bubble post about. Only then give a walk topic: the broad subject of the bubble that holds the digest\'s subject.',
    'When in doubt, or when most of what the channels post is within the digest\'s subject, answer with null.',
    `Write the walk topic in ${LANGUAGES[language].label}: "topicStatement" is one sentence, "coverage" a list of up to five broad subjects, most important first.`,
    'Answer with JSON only: {"walkTopic":null} or {"walkTopic":{"topicStatement":"...","coverage":["..."]}}',
  ].join('\n');

/** An answer that names no topic is a no: asked to correct it, the model would make one up. */
const answerSchema = z.object({
  walkTopic: z.object({ topicStatement: z.string().default(''), coverage: z.array(z.string()).default([]) }).nullish(),
});

/** The same topic and coverage as the criteria is no offer. */
const sameAsCriteria = (topic: WalkTopic, summary: InterviewSummary) =>
  topic.topicStatement === summary.topicStatement.trim() && JSON.stringify(topic.coverage) === JSON.stringify(cleaned(summary.coverage));

export async function suggestWalkTopic(req: {
  description: string;
  lookup: LookupResult;
  summary: InterviewSummary;
}): Promise<WalkTopicSuggestion> {
  if (req.lookup.model === null) return { walkTopic: null, costUsd: 0 };
  const user = JSON.stringify(
    {
      description: req.description,
      factSheet: req.lookup.factSheet,
      channels: channelsForQuestions(req.lookup.channels).map((c) => ({ title: c.title, about: c.about, excerpts: c.excerpts })),
      digest: { topicStatement: req.summary.topicStatement, coverage: req.summary.coverage },
    },
    null,
    1,
  );
  try {
    const res = await chatJson(
      { model: modelOf('planner'), reasoningEffort: plannerEffort(), system: system(req.summary.language), user, temperature: 0.2 },
      answerSchema,
      { repair: repairFor(user) },
    );
    const offered = res.ok ? walkTopicToSave(res.data.walkTopic) : null;
    return { walkTopic: offered?.topicStatement && !sameAsCriteria(offered, req.summary) ? offered : null, ...spentOf(res.usage) };
  } catch (err) {
    // The offer is an extra: without it the interview ends as it did.
    console.warn('[planner] no walk topic offered:', (err as Error).message);
    return { walkTopic: null, ...spentOf(paidUsage(err) ?? zeroUsage) };
  }
}
