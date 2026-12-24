// What shaped a selection, from its snapshot: the criteria, thresholds and model first.

import React from 'react';
import { Card, CardHeader } from '../ui';
import { Fact, SnapshotValue } from '../SnapshotValue';
import { SNAPSHOT_FIELDS, fieldWords } from '../snapshotFields';
import type { SelectionSnapshot, Value } from '../../server/snapshot';

/** Shown first; the rest is one click away. */
const MAIN = [
  'criteria.topicStatement',
  'criteria.coverage',
  'criteria.filterRules',
  'thresholds.relevanceThreshold',
  'thresholds.minSignal',
  'jev.model',
];

export function SelectionFacts({ snapshot }: { snapshot: SelectionSnapshot | null }) {
  if (!snapshot) {
    return (
      <Card>
        <CardHeader title="Criteria" />
        <p className="px-5 py-5 text-[13px] text-muted">unknown: nothing was kept about how this selection was made.</p>
      </Card>
    );
  }
  const fact = (key: string) => {
    const [group, name] = key.split('.') as [keyof SelectionSnapshot, string?];
    const value = (name ? (snapshot[group] as Record<string, unknown>)[name] : snapshot[group]) as Value<unknown>;
    const { label, help, format } = fieldWords(key);
    return (
      <Fact key={key} label={label} help={help}>
        <SnapshotValue value={value} format={format} />
      </Fact>
    );
  };
  return (
    <Card>
      <CardHeader title="Criteria" subtitle="What this selection asked of each post. Kept with the selection: later changes to the project don't change these values." />
      <div className="space-y-4 p-5">
        <dl className="space-y-4">{MAIN.map(fact)}</dl>
        <details>
          <summary className="cursor-pointer text-[13px] font-medium text-accent">All prefilter and Jev settings</summary>
          <dl className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
            {Object.keys(SNAPSHOT_FIELDS)
              .filter((key) => !MAIN.includes(key))
              .map(fact)}
          </dl>
        </details>
      </div>
    </Card>
  );
}
