// On the start of a walk that a scope check filled in (#149): why these seeds.

import React from 'react';
import { Callout } from '../ui';
import { countWords } from '../../shared/words';
import type { SeedWithMatches } from '../../shared/wayOut';

export function SeedsFromCheck({ seeds }: { seeds: SeedWithMatches[] }) {
  return (
    <Callout tone="accent" title="Filled in from the scope check">
      <p className="break-words">
        The collection has too little on your question. The topic below was made from the question: change it as you like.
        {seeds.length > 0 ? ' The walk starts from the channels with the most matching posts:' : ' No channel with a username had a matching post, so pick the seeds yourself.'}
      </p>
      {seeds.length > 0 ? (
        <ul className="mt-1 list-disc pl-5 break-words">
          {seeds.map((s) => (
            <li key={s.tgId}>
              <bdi>{s.title}</bdi> (@{s.username}): {countWords(s.matching, 'matching post')}
            </li>
          ))}
        </ul>
      ) : null}
    </Callout>
  );
}
