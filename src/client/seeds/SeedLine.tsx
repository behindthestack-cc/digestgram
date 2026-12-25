// Which channels a collection began with, in one line: two sides of a project are told apart by it (#165).

import React from 'react';
import { seedName, type Seed } from '../../shared/seeds';

const SHOWN = 3;

export function SeedLine({ seeds }: { seeds: Seed[] | undefined }) {
  if (!seeds?.length) return null;
  const more = seeds.length - SHOWN;
  return (
    <span className="block text-[12.5px] break-words text-muted">
      Seed channels:{' '}
      {seeds.slice(0, SHOWN).map((s, i) => (
        <React.Fragment key={s.tgId}>
          {i ? ', ' : ''}
          <bdi>{seedName(s)}</bdi>
        </React.Fragment>
      ))}
      {more > 0 ? ` and ${more} more` : ''}
    </span>
  );
}
