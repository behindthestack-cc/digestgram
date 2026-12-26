// Whether a project's walk asks Jev something else than its selection criteria do (#92).

import { cleaned } from '../../shared/brief.js';
import type { Project } from '../../shared/types.js';
import { askedNow, questionOf } from '../selections/question.js';
import type { BriefFields, FilterBrief } from '../filter/brief.js';
import type { JevSettings } from '../filter/jev.js';

export interface WalkQuestion {
  /** What the walk asks. It is the criteria where `own` is false. */
  brief: FilterBrief;
  /** The walk asks another question, so the run makes two selections. */
  own: boolean;
}

/**
 * Decided on what Jev is asked, not on whether the field is filled: a walk topic that gives the same
 * question is treated as none, and nothing is asked twice. A walk topic has no filter rules, and a
 * blank rule of the brief is no difference to that.
 */
export function walkQuestion(project: Pick<Project, 'walkTopic'>, criteria: BriefFields, jev: JevSettings): WalkQuestion {
  const { walkTopic } = project;
  if (!walkTopic || !jev.enabled) return { brief: criteria, own: false };
  const brief: FilterBrief = { topicStatement: walkTopic.topicStatement, coverage: walkTopic.coverage, filterRules: [] };
  const question = (of: FilterBrief) =>
    questionOf({ channel: '', text: '' }, askedNow({ brief: of, model: jev.model, askKind: jev.askKind, maxCharsPerPost: jev.maxCharsPerPost }));
  return question(brief) === question({ ...criteria, filterRules: cleaned(criteria.filterRules) }) ? { brief: criteria, own: false } : { brief, own: true };
}
