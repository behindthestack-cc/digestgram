// What was made from a result (#113): selections chosen from its findings and questions on the posts
// it cites. The page of the result and the lists show it the same way.

import React from 'react';
import { cx } from '../ui';
import type { MadeFromIt } from '../../shared/origins';

export function MadeFromItList({ items, className }: { items?: MadeFromIt[]; className?: string }) {
  if (!items?.length) return null;
  return (
    <p className={cx('text-[12.5px] break-words text-muted [overflow-wrap:anywhere]', className)}>
      Made from it:{' '}
      {items.map((i, at) => (
        <React.Fragment key={i.id}>
          {at > 0 ? ', ' : ''}
          {i.kind === 'selection' ? 'the selection ' : 'the question '}
          <a className="text-accent underline" href={`#/${i.kind}/${i.id}`}>
            “<bdi>{i.name}</bdi>”
          </a>
        </React.Fragment>
      ))}
    </p>
  );
}
