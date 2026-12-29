// The usage stop of the Claude subscription (#180): how much of the week is used, and where Digestgram stops.

import { useEffect, useState } from 'react';
import { api } from '../api';
import { Callout, Input } from '../ui';
import { utcTime } from '../../shared/snapshotWords';
import type { UsageStop } from '../../shared/types';

export function UsageStopSettings() {
  const [current, setCurrent] = useState<UsageStop | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.usageStop().then(setCurrent, (err: Error) => setError(err.message));
  }, []);

  const save = (patch: Partial<Pick<UsageStop, 'on' | 'percent'>>) => {
    setError(null);
    api.saveUsageStop(patch).then(setCurrent, (err: Error) => setError(err.message));
  };

  if (!current) return error ? <Callout tone="bad">{error}</Callout> : null;
  const { on, percent, used, resetsAt } = current;
  return (
    <div className="space-y-2 border-t border-rule pt-3">
      {error ? <Callout tone="bad">{error}</Callout> : null}
      <p>
        {used === null || resetsAt === null
          ? 'How much of the weekly usage limit is used isn’t known yet, so the usage stop can’t work yet. It is known after the next answer of Claude Code.'
          : `${Math.round(used * 100)}% of the weekly usage limit is used. It resets on ${utcTime(resetsAt)}.`}
      </p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="flex items-center gap-2 text-ink">
          <input type="checkbox" checked={on} onChange={(e) => save({ on: e.target.checked })} />
          Stop before the limit
        </label>
        <label className="flex items-center gap-2">
          at
          {/* The field fills what holds it. */}
          <span className="w-20">
            <Input
              key={percent}
              type="number"
              min={1}
              max={100}
              defaultValue={percent}
              disabled={!on}
              onBlur={(e) => {
                const typed = Number(e.target.value);
                if (typed !== percent) save({ percent: typed });
              }}
            />
          </span>
          % of the weekly limit
        </label>
      </div>
      <p className="text-muted">
        No further request starts then, and your own work with Claude has room. Up to 8 requests may be on their way when the
        stop comes, and they finish. Where your plan goes on over its limit for money, Digestgram stops as soon as it sees
        that, with the stop turned off too; those on their way may be paid.
      </p>
    </div>
  );
}
