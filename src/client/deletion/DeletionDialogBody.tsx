// What the dialog asks with: everything the deletion removes, as the server listed it.

import React from 'react';
import { Callout, formatDateTime, formatNumber } from '../ui';
import { selectionName } from '../names';
import type { Deletion, UsingJob } from '../../shared/deletion';

const USING: Record<UsingJob['kind'], string> = {
  walk: 'A walk is using it.',
  selection: 'A job that makes a selection is using it.',
  digest: 'A job that writes a digest is using it.',
};

function Items({ items }: { items: { key: string; text: string }[] }) {
  return (
    <ul className="mt-1 list-disc space-y-0.5 pl-5">
      {items.map((i) => (
        <li key={i.key} className="break-words" dir="auto">
          {i.text}
        </li>
      ))}
    </ul>
  );
}

export function DeletionDialogBody({ deletion: { list, inUse } }: { deletion: Deletion }) {
  if (inUse) {
    return (
      <Callout tone="warn" title="It can't be deleted now">
        {USING[inUse.kind]} Wait until it is done, or cancel it, and delete then.{' '}
        <a className="text-accent underline" href={`#/run/${inUse.runId}`}>
          See the job
        </a>
      </Callout>
    );
  }
  const selections = list.selections.map((s) => ({ key: s.id, text: `${selectionName(s)} (${formatDateTime(s.createdAt)})` }));
  const runs = list.runs.length;
  return (
    <div className="space-y-3">
      {list.kind === 'collection' ? (
        <>
          <p>
            This deletes the collection with its {formatNumber(list.posts)} posts and its channels, and every selection of it:
          </p>
          {selections.length > 0 ? <Items items={selections} /> : <p className="text-muted">It has no selection.</p>}
        </>
      ) : (
        <p>This deletes the selection with its verdicts. The posts stay in the collection.</p>
      )}
      {list.digests.length > 0 ? (
        <div>
          <p>These digests are deleted too:</p>
          <Items items={list.digests.map((d) => ({ key: d.id, text: d.title }))} />
        </div>
      ) : (
        <p>No digest was written from it.</p>
      )}
      <p className="text-muted">
        {runs === 1 ? '1 run stays' : `${formatNumber(runs)} runs stay`} in the list of runs, with numbers and log, and{' '}
        {runs === 1 ? 'says' : 'say'} that the result was deleted. This can't be undone.
      </p>
    </div>
  );
}
