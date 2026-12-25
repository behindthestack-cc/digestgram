// What the page of a merged collection says about its parts, and an original about what was made from it (#159).

import React from 'react';
import { Card, CardHeader, Pill, formatNumber } from '../ui';
import { mergedName, type MadeMerged, type MergedInfo } from '../../shared/merge';
import { countWords } from '../../shared/words';
import { SharedTime, coversWords } from './words';

export function MadeFrom({ merged: m }: { merged: MergedInfo }) {
  const commentSets = m.parts.reduce((n, p) => n + p.commentSets, 0);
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
              {countWords(p.posts, 'post')} · {countWords(p.channels, 'channel')} · covers {coversWords(p.from, p.to)}
            </p>
            {p.inside.length > 0 ? (
              <p className="text-[12.5px] break-words text-muted">Itself merged from {p.inside.join(' and ')}.</p>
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
      <div className="space-y-3 border-t border-rule px-5 py-4 text-[13px] text-ink/90">
        <p>
          {countWords(m.postsInSeveral, 'post is', 'posts are')} in more than one part.{' '}
          {m.editedPosts === 0
            ? 'No post has a text that differs between parts.'
            : `${countWords(m.editedPosts, 'post has', 'posts have')} a text that differs between parts: marked “edited” in the list, with the later text.`}
        </p>
        <SharedTime sharedTime={m.sharedTime} uneven={m.uneven} />
        {commentSets > 0 ? (
          <p className="text-muted">
            The parts have {countWords(commentSets, 'comment set')}. None is in this collection; new ones can be fetched for a selection of it.
          </p>
        ) : null}
      </div>
    </Card>
  );
}

export function MadeInto({ made }: { made: MadeMerged[] }) {
  return (
    <div className="text-[13px] text-muted">
      <p>{formatNumber(made.length) === '1' ? 'A merged collection was' : 'Merged collections were'} made from this one; they stay if it is deleted:</p>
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
