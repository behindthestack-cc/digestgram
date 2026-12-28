// Which channels a collection began with, in one line: two sides of a project are told apart by it (#165).
// A list of collections decides for all its lines together which channels they name (nameSeeds).

import React from 'react';
import { seedName, type Seed } from '../../shared/seeds';
import { nameAlone, type Naming } from './nameSeeds';

export function SeedLine({ seeds, naming = nameAlone(seeds) }: { seeds?: Seed[] | undefined; naming?: Naming | undefined }) {
  if (!naming) return null;
  const { named, more } = naming;
  return (
    <span className="block text-[12.5px] break-words text-muted">
      Seed channels:{' '}
      {named.map((s, i) => (
        <React.Fragment key={s.tgId}>
          {i ? ', ' : ''}
          <bdi>{seedName(s)}</bdi>
        </React.Fragment>
      ))}
      {more > 0 ? ` and ${more} more` : ''}
    </span>
  );
}
