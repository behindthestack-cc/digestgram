// Above the form of a new selection that a scope check filled in (#149): what was changed and why,
// and the one button that costs money.

import React from 'react';
import { Sparkles } from 'lucide-react';
import { Button, Card, CardHeader } from '../ui';
import { costWords } from './words';
import { priceWords } from '../../shared/subscription';
import type { SelectionPrefill } from '../../shared/wayOut';
import { modelTextDirection } from '../../shared/textDirection';

const TITLES: Record<SelectionPrefill['way'], string> = {
  thresholds: 'What the selection keeps, from the scope check',
  wider: 'A wider selection, from the scope check',
  narrower: 'A narrower selection, from the scope check',
};

export function FromCheckView({
  prefill,
  added,
  note,
  costUsd,
  tokens,
  busy,
  onSuggest,
}: {
  prefill: SelectionPrefill;
  /** The lines of the criteria that are new, as they are now. */
  added: string[];
  note: string | null;
  /** What the suggestions cost; null before one was asked for. */
  costUsd: number | null;
  tokens?: number;
  busy: boolean;
  onSuggest: () => void;
}) {
  return (
    <Card>
      <CardHeader title={TITLES[prefill.way]} subtitle={`The form is filled in. ${costUsd === null ? 'Nothing was asked, made or saved yet.' : 'The selection is not made yet.'}`} />
      <div className="space-y-3 p-5 text-[13px] break-words">
        <p className="text-muted">
          For the question: <bdi className="text-ink">{prefill.question}</bdi>
        </p>
        {added.length > 0 ? (
          <div>
            <p className="font-medium text-ink">{prefill.way === 'narrower' ? 'The criteria are now' : 'Added to the criteria'}</p>
            <ul className="list-disc pl-5">
              {added.map((line, i) => (
                <li key={i} dir={modelTextDirection(line)}>
                  {line}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {note ? <p>{note}</p> : null}
        {prefill.suggest ? (
          <div className="space-y-1">
            <Button type="button" className="max-w-full text-left whitespace-normal!" loading={busy} icon={<Sparkles className="h-4 w-4" />} onClick={onSuggest}>
              Suggest criteria from the question · {costWords(prefill.suggest)}
            </Button>
            {costUsd !== null ? <p className="text-[12.5px] text-muted">Suggestions cost {priceWords(costUsd, tokens)} so far.</p> : null}
          </div>
        ) : null}
      </div>
    </Card>
  );
}
