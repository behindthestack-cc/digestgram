// On the start of a walk that a scope check filled in (#149): why these seeds.

import React from 'react';
import { Callout } from '../ui';
import { countWords } from '../../shared/words';
import type { SeedWithMatches } from '../../shared/wayOut';

export function SeedsFromCheck({ seeds }: { seeds: SeedWithMatches[] }) {
  return (
    <Callout tone="accent" title="Filled in from the scope check">
      <p className="break-words">
        The collection has too little on your question. The topic is your question: change it as you like.
        {seeds.length > 0
          ? ' These channels have the most posts that seem to be about it, and are chosen as seeds:'
          : ' No channel with a public name has a post that seems to be about it, so choose the seeds yourself.'}
      </p>
      {seeds.length > 0 ? (
        <ul className="mt-1 list-disc pl-5 break-words">
          {seeds.map((s) => (
            <li key={s.tgId}>
              <bdi>{s.title}</bdi> (@{s.username}): {countWords(s.matching, 'post')}
            </li>
          ))}
        </ul>
      ) : null}
      <p className="mt-1">Nothing is saved until you create the project, and the walk starts only when you run it.</p>
    </Callout>
  );
}
