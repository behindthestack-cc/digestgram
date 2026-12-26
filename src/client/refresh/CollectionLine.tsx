import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button, Card } from '../ui';
import { navigate } from '../navigation/route';
import { refreshApi } from './api';
import { originName } from './words';
import type { CollectionLine } from '../../shared/refresh';

const STATE = { running: 'is going on', asking: 'waits for your answer', stopped: 'stopped', done: 'is done' } as const;

/** On a collection's page: the button that repeats it, and both directions of its line (#161). */
export function RefreshBox({ collectionId, beingMade }: { collectionId: string; beingMade: boolean }) {
  const [line, setLine] = useState<CollectionLine | null>(null);
  useEffect(() => {
    let over = false;
    refreshApi.line(collectionId).then((l) => !over && setLine(l), () => {});
    return () => {
      over = true;
    };
  }, [collectionId]);
  return <LineBox collectionId={collectionId} beingMade={beingMade} line={line} />;
}

export function LineBox({ collectionId, beingMade, line }: { collectionId: string; beingMade: boolean; line: CollectionLine | null }) {
  const last = line?.refreshes[0];
  const open = last && last.state !== 'done' ? last : null;
  return (
    <Card className="space-y-2 px-5 py-4 text-[13px] text-muted">
      {line?.of ? (
        <p>
          A refresh of{' '}
          {line.of.there ? (
            <a className="text-accent underline" href={`#/collection/${line.of.id}`}>
              {originName(line.of)}
            </a>
          ) : (
            `${originName(line.of)}, since deleted`
          )}
          {line.of.nearest ? (
            <>
              ; still there is{' '}
              <a className="text-accent underline" href={`#/collection/${line.of.nearest}`}>
                the one before it
              </a>
            </>
          ) : null}
          .{line.of.there || line.of.nearest ? (
            <>
              {' '}
              <a className="text-accent underline" href={`#/changes/${line.of.there ? line.of.id : line.of.nearest}/${collectionId}`}>
                What changed since then
              </a>
              .
            </>
          ) : null}
          {line.of.sameChannels ? ' It read the same channels; their depth and “found through” are those of the earlier walk, which this one didn’t find again.' : ''}
        </p>
      ) : null}
      {line?.next.map((id, i) => (
        <p key={id}>
          <a className="text-accent underline" href={`#/collection/${id}`}>
            {line.next.length > 1 ? `Refresh ${i + 1} of this collection` : 'The refresh of this collection'}
          </a>
          {' · '}
          <a className="text-accent underline" href={`#/changes/${collectionId}/${id}`}>
            What changed
          </a>
        </p>
      ))}
      {open ? (
        <p>
          A refresh {STATE[open.state]}.{' '}
          <a className="text-accent underline" href={`#/refresh/${open.id}`}>
            See its steps
          </a>
          .
        </p>
      ) : null}
      {beingMade ? null : (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" icon={<RefreshCw className="h-4 w-4" />} onClick={() => navigate(`collection/${collectionId}/refresh`)}>
            Refresh
          </Button>
          <span>The same again with today’s posts, in a new collection. You see the price first.</span>
        </div>
      )}
    </Card>
  );
}
