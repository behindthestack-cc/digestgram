// What the page of a merged collection says about its parts, and an original about what was made from it (#159).

import React from 'react';
import { Card, CardHeader, Pill } from '../ui';
import { mergedName, type MadeMerged, type MergedInfo } from '../../shared/merge';
import { countWords } from '../../shared/words';
import { SharedTime, coversWords } from './words';

export function MadeFrom({ merged: m, projectId }: { merged: MergedInfo; projectId?: string }) {
  return (
    <Card>
      <CardHeader
        title="Made from"
        subtitle="Nothing was walked for this collection: it holds the posts of these parts, each once. A post in several parts keeps the later reading of it."
      />
      <div className="divide-y divide-rule">
        {m.parts.map((p, i) => (
          <div key={i} className="px-5 py-3">
            <p className="flex flex-wrap items-center gap-2 text-[13.5px] font-medium text-ink">
              <span className="min-w-0 break-words" dir="auto">
                {p.shortName}
              </span>
              {p.status === 'incomplete' ? <Pill tone="warn">incomplete</Pill> : null}
            </p>
            <p className="text-[12.5px] break-words text-muted">
              {countWords(p.posts, 'post')} · {countWords(p.channels, 'channel')} · {coversWords(p.from, p.to)}
            </p>
            {p.inside.length > 0 ? (
              <p className="text-[12.5px] break-words text-muted">Itself merged from <bdi>{p.inside.join(' + ')}</bdi>.</p>
            ) : null}
            <p className="text-[12.5px] break-words text-muted">
              {p.exists ? (
                <a className="text-accent underline" href={`#/collection/${p.sourceId}`}>
                  {p.name ? <bdi>{p.name}</bdi> : 'Open the collection'}
                </a>
              ) : (
                <>
                  {p.name ? <bdi>“{p.name}”</bdi> : 'The collection'} was deleted; its posts are still here.
                </>
              )}
            </p>
          </div>
        ))}
      </div>
      {m.uneven || m.sharedTime === null || m.commentSets > 0 ? (
        <div className="space-y-3 border-t border-rule px-5 py-4 text-[13px] text-ink/90">
          <SharedTime sharedTime={m.sharedTime} uneven={m.uneven} projectId={projectId} />
          {m.commentSets > 0 ? (
            <p className="text-muted">
              The parts have {countWords(m.commentSets, 'comment set')}. None is in this collection; new ones can be fetched for a selection of it.
            </p>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}

export function MadeInto({ made }: { made: MadeMerged[] }) {
  return (
    <div className="text-[13px] text-muted">
      <p>{made.length === 1 ? 'A merged collection was' : 'Merged collections were'} made from this one; they stay if it is deleted:</p>
      <ul className="mt-1 list-disc pl-5">
        {made.map((c) => (
          <li key={c.id} className="break-words">
            <a className="text-accent underline" href={`#/collection/${c.id}`}>
              <bdi>{mergedName(c.names)}</bdi>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
