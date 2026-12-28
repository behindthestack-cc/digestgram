import React from 'react';
import { loadFailure } from '../api';
import { Callout } from '../ui';
import { asksAgain } from './follow';

export const TRYING = 'Trying again every few seconds.';

/** A page before its first answer: why it isn't there, and that it goes on trying where it does. */
export function NotLoaded({ failure }: { failure: Error }) {
  return (
    <Callout tone="bad">
      <p>{loadFailure(failure)}</p>
      {asksAgain(failure) ? <p>{TRYING}</p> : null}
    </Callout>
  );
}
