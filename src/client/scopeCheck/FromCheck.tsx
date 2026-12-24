// Above the form of a new selection that a scope check filled in (#149): what was changed and why,
// and the one button that costs money.

import React from 'react';
import { Sparkles } from 'lucide-react';
import { Button, Card, CardHeader } from '../ui';
import { costWords } from './words';
import { formatUsd } from '../../shared/format';
import type { SelectionPrefill } from '../../shared/wayOut';

const TITLES: Record<SelectionPrefill['way'], string> = {
  thresholds: 'Lower thresholds, from the scope check',
  wider: 'A wider selection, from the scope check',
  narrower: 'A narrower selection, from the scope check',
};

export function FromCheckView({
  prefill,
  added,
  note,
  costUsd,
  busy,
  onSuggest,
}: {
  prefill: SelectionPrefill;
  /** The lines of the criteria that are new, as they are now. */
  added: string[];
  note: string | null;
  /** What the suggestion cost; null before it was asked. */
  costUsd: number | null;
  busy: boolean;
  onSuggest: () => void;
}) {
  return (
    <Card>
      <CardHeader title={TITLES[prefill.way]} subtitle="The form is filled in. Nothing was asked, made or saved yet." />
      <div className="space-y-3 p-5 text-[13px] break-words">
        <p className="text-muted">
          For the question: <bdi className="text-ink">{prefill.question}</bdi>
        </p>
        {added.length > 0 ? (
          <div>
            <p className="font-medium text-ink">{prefill.way === 'narrower' ? 'The criteria are now' : 'Added to the criteria'}</p>
            <ul className="list-disc pl-5">
              {added.map((line, i) => (
                <li key={i} dir="auto">
                  {line}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {note ? <p>{note}</p> : null}
        {prefill.suggestUsd !== null ? (
          <div className="space-y-1">
            <Button type="button" className="max-w-full text-left whitespace-normal!" loading={busy} icon={<Sparkles className="h-4 w-4" />} onClick={onSuggest}>
              Suggest criteria from the question · {costWords({ costUsd: prefill.suggestUsd })}
            </Button>
            {costUsd !== null ? <p className="text-[12.5px] text-muted">The suggestion cost {formatUsd(costUsd)}.</p> : null}
          </div>
        ) : null}
      </div>
    </Card>
  );
}
