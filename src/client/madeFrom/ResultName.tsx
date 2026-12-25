// A result named beside another one (#113). A question can be long, so only its start stands there.

import React from 'react';
import { shortened } from '../../shared/words';
import { citedByWords, DELETED_WORDS } from '../../shared/analysisWords';
import type { OnlyView } from '../../shared/madeFrom';
import { modelTextDirection } from '../../shared/textDirection';

/** How much of a question names it beside something else. */
export const NAME_CHARS = 80;

/** Without an address it is only named, as where the result was deleted. A digest’s title is a model’s text, a question the user’s. */
export function ResultName({ name, href, ofDigest }: { name: string; href?: string; ofDigest?: boolean }) {
  const words = (
    <>
      “<bdi dir={ofDigest ? modelTextDirection(name) : undefined}>{shortened(name, NAME_CHARS)}</bdi>”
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
      {citedByWords(only.kind)}
      <ResultName name={only.name} ofDigest={only.kind === 'digest'} href={only.deleted ? undefined : `#/${only.kind}/${only.id}`} />
      {only.deleted ? DELETED_WORDS : ''}
    </>
  );
}
