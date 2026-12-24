// A result named beside another one (#113). A question can be long, so only its start stands there.

import React from 'react';
import { shortened } from '../../shared/words';
import type { OnlyView } from '../../shared/madeFrom';

/** How much of a question names it beside something else. */
export const NAME_CHARS = 80;

/** Without an address it is only named, as where the result was deleted. */
export function ResultName({ name, href }: { name: string; href?: string }) {
  const words = (
    <>
      “<bdi>{shortened(name, NAME_CHARS)}</bdi>”
    </>
  );
  return href ? (
    <a className="text-accent underline" href={href}>
      {words}
    </a>
  ) : (
    words
  );
}

/** The result whose cited posts a question was asked of. */
export function CitedBy({ only }: { only: OnlyView }) {
  return (
    <>
      cited by {only.kind === 'digest' ? 'the digest' : 'the result of'}{' '}
      <ResultName name={only.name} href={only.deleted ? undefined : `#/${only.kind}/${only.id}`} />
      {only.deleted ? ', which was deleted' : ''}
    </>
  );
}
