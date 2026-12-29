// The usage stop of the Claude subscription (#180): how much of the week is used, and where Digestgram stops.

import { useEffect, useState } from 'react';
import { api } from '../api';
import { Callout, Input } from '../ui';
import { utcTime } from '../../shared/snapshotWords';
import type { UsageStop } from '../../shared/types';

/**
 * Off the subscription it is shown while something of the plan is known: continued digests and missing parts ask
 * the models they began with, and name this setting where it stops them.
 */
export function UsageStopSettings({ onClaude }: { onClaude: boolean }) {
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
  const { on, percent, used, resetsAt, reachedUntil, atOnce } = current;
  if (!onClaude && used === null && reachedUntil === null) return null;
  return (
    <div className="space-y-2 border-t border-rule pt-3">
      {error ? <Callout tone="bad">{error}</Callout> : null}
      <p>
        {used === null || resetsAt === null
          ? 'How much of the weekly usage limit is used isn’t known yet, so the usage stop can’t work yet. It is known after the next answer of Claude Code.'
          : `${Math.round(used * 100)}% of the weekly usage limit is used. It resets on ${utcTime(resetsAt)}.`}
      </p>
      {reachedUntil === null ? null : <p>A limit of your plan is reached, so Claude isn’t asked until {utcTime(reachedUntil)}.</p>}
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
        No further request starts then, and your own work with Claude has room. Up to {atOnce} requests may be on their way when
        the stop comes, and they finish. Where your plan goes on over its limit for money, Digestgram stops as soon as it sees
        that, with the stop turned off too; those on their way may be paid.
      </p>
    </div>
  );
}
