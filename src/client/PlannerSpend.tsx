import React from 'react';
import { Pill } from './ui';
import { priceWords } from '../shared/subscription';

/** What the planner took so far, beside a button where there is one. Only tokens make it long enough to need a second line. */
export function PlannerSpend({ usd, tokens, button }: { usd: number; tokens?: number; button?: React.ReactNode }) {
  const pill = (
    <Pill tone="accent" wrap={Boolean(tokens)}>
      Planner spend {priceWords(usd, tokens)}
    </Pill>
  );
  if (!button) return pill;
  // Beside the button a phone would squeeze the tokens into a column of single words.
  return (
    <div className={tokens ? 'flex flex-col items-end gap-2 sm:flex-row sm:items-center' : 'flex items-center gap-2'}>
      {pill}
      {button}
    </div>
  );
}
