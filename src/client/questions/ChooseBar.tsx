// Making a selection from findings (#113): from the marked ones, or else from all under the filter.

import React from 'react';
import { Button } from '../ui';
import { countWords } from '../../shared/words';
import { filteredChoice, markedChoice, type ChoiceRequest } from '../../shared/findingChoice';
import { filterFindings, filterToParams, NO_SORT, type FindingFilter } from '../../shared/findingFilter';
import type { Column, FindingView } from '../../shared/questions';
import type { UnifiedName } from '../../shared/answers';

/** What is sent: the marked findings, or else the filter. */
export const choiceRequest = (marked: ReadonlySet<number>, filter: FindingFilter): ChoiceRequest =>
  marked.size > 0 ? { ids: [...marked] } : { filter: filterToParams(filter, NO_SORT).toString() };

export function ChooseBar({
  findings,
  marked,
  filter,
  columns,
  names,
  busy = false,
  onChoose,
  onClear,
}: {
  findings: FindingView[];
  marked: ReadonlySet<number>;
  filter: FindingFilter;
  columns: Column[];
  names?: UnifiedName[];
  busy?: boolean;
  onChoose: (request: ChoiceRequest) => void;
  onClear: () => void;
}) {
  const choice = marked.size > 0 ? markedChoice(findings, marked) : filteredChoice(findings, filter, columns, names);
  const shown = filterFindings(findings, filter, columns, names);
  if (marked.size === 0 && shown.length === 0) return null;
  const hidden = marked.size - shown.filter((f) => marked.has(f.id)).length;
  const posts = choice.postIds.length;
  const said = [
    marked.size > 0 ? `${marked.size} marked${hidden > 0 ? `, ${hidden} of them hidden by the filter` : ''}.` : '',
    posts > 0 ? `It gets ${countWords(posts, 'post')}, free.` : 'There is no post to select.',
    choice.excludedLeftOut > 0 ? `${countWords(choice.excludedLeftOut, 'excluded finding is', 'excluded findings are')} left out.` : '',
    choice.withoutPost > 0 ? `${countWords(choice.withoutPost, 'finding names', 'findings name')} no post and ${choice.withoutPost === 1 ? 'is' : 'are'} left out.` : '',
  ].filter(Boolean);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px]">
      {posts > 0 ? (
        <Button size="sm" loading={busy} onClick={() => onChoose(choiceRequest(marked, filter))}>
          New selection from {marked.size > 0 ? `the ${marked.size} marked` : 'these findings'}
        </Button>
      ) : null}
      <span className="text-muted">{said.join(' ')}</span>
      {marked.size > 0 ? (
        <button type="button" className="cursor-pointer text-accent underline" onClick={onClear}>
          Clear marks
        </button>
      ) : (
        <span className="text-muted">Mark findings to choose only some.</span>
      )}
    </div>
  );
}
