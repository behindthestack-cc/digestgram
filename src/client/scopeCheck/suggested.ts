import { cleaned } from '../../shared/brief';
import type { Criteria } from '../../shared/selectionSettings';
import type { CriteriaSuggestion } from '../../shared/wayOut';

const words = (c: Criteria): string => JSON.stringify([c.topicStatement.trim(), cleaned(c.coverage), cleaned(c.filterRules)]);

/**
 * The criteria of the form after a model suggested some (#149). They take the place of those the form
 * was filled with; what the user has changed since stays, and only the new lines are added to it.
 */
export function criteriaWith(now: Criteria, filled: Criteria, { criteria, added }: Pick<CriteriaSuggestion, 'criteria' | 'added'>): Criteria {
  if (words(now) === words(filled)) return criteria;
  return { ...now, coverage: [...now.coverage, ...added.filter((line) => !now.coverage.includes(line))] };
}
