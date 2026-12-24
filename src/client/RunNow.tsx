import React, { useEffect, useState } from 'react';
import { Play } from 'lucide-react';
import { Button, Select, formatUsd } from './ui';
import { windowOptionsFor } from './settingsCopy';
import { countWords } from '../shared/words';
import { followCost } from '../shared/followCost';
import { DIGEST, NOTHING, UNSET_CHOICE } from '../shared/thenRun';
import type { ListedPrompt } from '../shared/prompts';
import type { RunSummary } from '../shared/types';

/**
 * The choice to start the run with. Without the list of prompts nobody knows whether the remembered one
 * still exists, so only what the user picked is sent, and else the project's last choice counts.
 */
export const choiceToStart = ({ picked, shown, loaded }: { picked: string | null; shown: string; loaded: boolean }): string | undefined =>
  picked ?? (loaded ? shown : undefined);

/**
 * "Run now": the window of this one run, what to run on the selection it makes, and the button. The
 * window never changes the project; the choice is remembered with it.
 */
export function RunNow({
  lookbackHours,
  thenRun,
  prompts,
  runs = [],
  onStart,
  loading,
  disabled,
  running,
}: {
  lookbackHours: number;
  /** The project's last choice; absent in a project from before the choice. */
  thenRun?: string;
  /** The supplied and saved prompts; null while they load. */
  prompts: ListedPrompt[] | null;
  /** The project's runs, newest first: what the choice cost before. */
  runs?: RunSummary[];
  /** `thenRun` as `choiceToStart` says. */
  onStart: (lookbackHours: number, thenRun?: string) => void;
  loading?: boolean;
  disabled?: boolean;
  running?: boolean;
}) {
  const [hours, setHours] = useState(lookbackHours);
  // A new lookback of the project sets the window anew, and leaves what the user chose to run.
  useEffect(() => setHours(lookbackHours), [lookbackHours]);
  const [picked, setPicked] = useState<string | null>(null);
  const options = windowOptionsFor(lookbackHours);

  const stored = thenRun ?? UNSET_CHOICE;
  const known = (choice: string) => choice === NOTHING || choice === DIGEST || !prompts || prompts.some((p) => p.id === choice);
  const gone = !known(stored);
  const choice = picked ?? (gone ? NOTHING : stored);

  return (
    <div className="flex max-w-full flex-col gap-1 xl:items-end">
      <div className="flex flex-wrap items-center gap-2 xl:justify-end">
        <Select aria-label="Window for this run" value={hours} onChange={(e) => setHours(Number(e.target.value))} className="!w-32">
          {options.map((o) => (
            <option key={o.hours} value={o.hours}>
              {o.label}
            </option>
          ))}
        </Select>
        <label className="flex min-w-0 items-center gap-2 text-[13px] text-muted">
          <span className="shrink-0">then run</span>
          <Select value={choice} onChange={(e) => setPicked(e.target.value)} className="!w-64 min-w-0" dir="auto">
            <option value={NOTHING}>Nothing</option>
            <option value={DIGEST}>The digest</option>
            {(prompts ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
            {prompts ? null : stored !== NOTHING && stored !== DIGEST ? <option value={stored}>…</option> : null}
          </Select>
        </label>
        <Button
          variant="primary"
          onClick={() => onStart(hours, choiceToStart({ picked, shown: choice, loaded: prompts !== null }))}
          loading={loading}
          disabled={disabled || running}
          icon={<Play className="h-4 w-4" />}
        >
          {running ? 'Run in progress' : 'Run now'}
        </Button>
      </div>
      {gone && picked === null ? (
        <p className="text-[12.5px] text-warn xl:text-right">The prompt chosen last time was deleted. Choose what to run.</p>
      ) : null}
      <FollowNote runs={runs} choice={choice} />
    </div>
  );
}

/** What comes after the selection may cost, as far as it can be known before the walk. */
function FollowNote({ runs, choice }: { runs: RunSummary[]; choice: string }) {
  if (choice === NOTHING) return null;
  const cost = followCost(runs, choice);
  const what = choice === DIGEST ? 'The digest' : 'This prompt';
  if (!cost) {
    return (
      <p className="max-w-md text-[12.5px] text-muted xl:text-right">
        {what}’s cost can’t be known before the walk: it depends on the posts kept.
      </p>
    );
  }
  const range = formatUsd(cost.min) === formatUsd(cost.max) ? formatUsd(cost.max) : `${formatUsd(cost.min)} to ${formatUsd(cost.max)}`;
  return (
    <p className="max-w-md text-[12.5px] text-muted xl:text-right">
      {what} cost {range} in {cost.runs === 1 ? 'the last run' : `the last ${countWords(cost.runs, 'run')}`} of this project. More posts kept cost more.
    </p>
  );
}
