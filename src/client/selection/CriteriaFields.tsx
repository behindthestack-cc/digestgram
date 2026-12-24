// The criteria of a new selection, with the brief's editor parts and checks.

import React from 'react';
import { TextList, BriefWarnings } from '../BriefFields';
import { Card, CardHeader, GrowingTextarea, SectionTitle } from '../ui';
import { checkBrief } from '../../shared/briefCheck';
import type { Criteria } from '../../shared/selectionSettings';

export function CriteriaFields({
  criteria,
  note,
  onChange,
  children,
}: {
  criteria: Criteria;
  /** Why the fields may not be the selection's own; null when they are. */
  note: string | null;
  onChange: (criteria: Criteria) => void;
  /** What else belongs to this box, at its end. */
  children?: React.ReactNode;
}) {
  const warnings = checkBrief({ description: '', answers: [], keywords: [], ...criteria }, 'auto');
  return (
    <Card>
      <CardHeader
        title="What to look for"
        subtitle="Jev reads each post with these. Changing them asks Jev again, which costs money. The project’s brief is not changed."
      />
      <div className="space-y-4 p-5">
        {note ? <p className="text-[12.5px] text-warn">{note}</p> : null}
        <div>
          <SectionTitle>Topic</SectionTitle>
          <div className="flex">
            <GrowingTextarea
              aria-label="Topic"
              dir="auto"
              className="min-h-[60px]"
              value={criteria.topicStatement}
              onChange={(e) => onChange({ ...criteria, topicStatement: e.target.value })}
            />
          </div>
          <p className="mt-1 text-[12.5px] text-muted">What a post must be about to be kept.</p>
        </div>
        <div>
          <TextList title="Coverage" noun="coverage topic" items={criteria.coverage} onChange={(coverage) => onChange({ ...criteria, coverage })} reorder />
          <p className="mt-1 text-[12.5px] text-muted">What belongs to the topic, most important first. It can be empty.</p>
        </div>
        <div>
          <TextList
            title="Filter rules"
            noun="filter rule"
            items={criteria.filterRules}
            onChange={(filterRules) => onChange({ ...criteria, filterRules })}
          />
          <p className="mt-1 text-[12.5px] text-muted">Posts to leave out, such as “Drop posts that only greet”. It can be empty.</p>
        </div>
        <BriefWarnings warnings={warnings} />
        {children}
      </div>
    </Card>
  );
}
