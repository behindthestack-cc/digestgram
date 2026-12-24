// What shaped a collection, from its snapshot: the few that matter first, the rest one click away.

import React from 'react';
import { Card, CardHeader, formatDateTime } from '../ui';
import { Fact, SnapshotValue } from '../SnapshotValue';
import { shownFormat } from '../snapshotFields';
import { collectionFields, windowLength, type SnapshotField } from '../../shared/snapshotWords';
import type { CollectionSnapshot } from '../../server/snapshot';

export function CollectionFacts({ snapshot }: { snapshot: CollectionSnapshot | null }) {
  if (!snapshot) {
    return (
      <Card>
        <CardHeader title="What the walk asked for" />
        <p className="px-5 py-5 text-[13px] text-muted">unknown: nothing was kept about how this collection was made.</p>
      </Card>
    );
  }
  const { window } = snapshot;
  const { main, more } = collectionFields(snapshot);
  const fact = ({ label, help, value, format }: SnapshotField) => (
    <Fact key={label} label={label} help={help}>
      <SnapshotValue value={value} format={label === 'Walk topic' ? (v) => <span dir="auto">{v}</span> : shownFormat({ format })} />
    </Fact>
  );
  return (
    <Card>
      <CardHeader title="What the walk asked for" subtitle="Kept with the collection: later changes to the project don't change these values." />
      <div className="space-y-4 p-5">
        <dl className="space-y-4">
          {main.map(fact)}
          <Fact label="Window" help="How far back posts were read.">
            {windowLength(window)}
            <span className="block text-[12.5px] text-muted">
              from <SnapshotValue value={window.sinceUnix} format={(s) => formatDateTime(new Date(s * 1000).toISOString())} />
            </span>
          </Fact>
        </dl>
        <details>
          <summary className="cursor-pointer text-[13px] font-medium text-accent">All walk settings</summary>
          <dl className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">{more.map(fact)}</dl>
        </details>
      </div>
    </Card>
  );
}
