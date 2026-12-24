// What was made from a result (#113): selections chosen from its findings and questions on the posts
// it cites. The page of the result and the lists show it the same way.

import React from 'react';
import { cx } from '../ui';
import { ResultName } from './ResultName';
import type { MadeFromIt } from '../../shared/madeFrom';

export function MadeFromItList({ items, className }: { items?: MadeFromIt[]; className?: string }) {
  if (!items?.length) return null;
  return (
    <p className={cx('text-[12.5px] break-words text-muted [overflow-wrap:anywhere]', className)}>
      Made from it:{' '}
      {items.map((i, at) => (
        <React.Fragment key={i.id}>
          {at > 0 ? ', ' : ''}
          {i.kind === 'selection' ? 'the selection ' : 'the question '}
          <ResultName name={i.name} href={`#/${i.kind}/${i.id}`} />
        </React.Fragment>
      ))}
    </p>
  );
}
