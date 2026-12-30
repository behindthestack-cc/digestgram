import React, { useEffect, useState } from 'react';
import { Play } from 'lucide-react';
import { useOnClaude } from './claudeModels';
import { Button, Select, formatUsd } from './ui';
import { windowOptionsFor } from './settingsCopy';
import { countWords } from '../shared/words';
import { followCost } from '../shared/followCost';
import { DIGEST, NOTHING, UNSET_CHOICE } from '../shared/thenRun';
import { usdRange } from '../shared/format';
import { expectedTokens, withExpected } from '../shared/subscription';
import type { CostRange } from '../shared/questionForm';
import { LengthSelect, LengthWarning } from './digests/LengthPicker';
import { DEFAULT_LENGTH, type DigestLength, type DigestPromptView } from '../shared/digestLength';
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
  digest = null,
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
  /** The lengths of the digest and the project's last one; null while they load. */
  digest?: DigestPromptView | null;
  /** `thenRun` as `choiceToStart` says. */
  onStart: (lookbackHours: number, thenRun?: string, digestLength?: DigestLength) => void;
  loading?: boolean;
  disabled?: boolean;
  running?: boolean;
}) {
  const [hours, setHours] = useState(lookbackHours);
  // A new lookback of the project sets the window anew, and leaves what the user chose to run.
  useEffect(() => setHours(lookbackHours), [lookbackHours]);
  const [picked, setPicked] = useState<string | null>(null);
  const [pickedLength, setPickedLength] = useState<DigestLength | null>(null);
  const length = pickedLength ?? digest?.length ?? DEFAULT_LENGTH;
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
          onClick={() =>
            onStart(hours, choiceToStart({ picked, shown: choice, loaded: prompts !== null }), choice === DIGEST ? (pickedLength ?? undefined) : undefined)
          }
          loading={loading}
          disabled={disabled || running}
          icon={<Play className="h-4 w-4" />}
        >
          {running ? 'Run in progress' : 'Run now'}
        </Button>
      </div>
      {/* A row of its own, so that the row above stays narrow enough to stand beside the project's name. */}
      {choice === DIGEST && digest ? <LengthSelect value={length} onChange={setPickedLength} className="!w-64 max-w-full" /> : null}
      {gone && picked === null ? (
        <p className="text-[12.5px] text-warn xl:text-right">The prompt chosen last time was deleted. Choose what to run.</p>
      ) : null}
      {choice === DIGEST ? (
        <div className="max-w-md">
          <LengthWarning choice={digest?.choices.find((c) => c.length === length)} />
        </div>
      ) : null}
      <FollowNote runs={runs} choice={choice} length={length} digest={digest} />
    </div>
  );
}

/** What writing alone may take at most; null where nobody can say. */
function writingWords({ costHighUsd, tokensHigh }: CostRange): string | null {
  const tokens = expectedTokens({ tokensHigh });
  if (costHighUsd) return `Writing the digest costs up to about ${withExpected(formatUsd(costHighUsd), { tokensHigh })}`;
  return tokens ? `Writing the digest takes up to ${tokens}` : null;
}

/** What comes after the selection may cost, as far as it can be known before the walk. */
function FollowNote({ runs, choice, length, digest }: { runs: RunSummary[]; choice: string; length: DigestLength; digest: DigestPromptView | null }) {
  const onClaude = useOnClaude();
  if (choice === NOTHING) return null;
  const cost = followCost(runs, choice, length, onClaude);
  const what = choice === DIGEST ? 'The digest' : 'This prompt';
  if (!cost) return <NothingBefore what={what} choice={choice} length={length} digest={digest} />;
  const tokens = cost.tokens && { tokens: cost.tokens.min, tokensHigh: cost.tokens.max };
  const range = withExpected(cost.max === 0 && tokens ? null : usdRange(cost.min, cost.max), tokens ?? {});
  return (
    <p className="max-w-md text-[12.5px] text-muted xl:text-right">
      {what} {cost.max === 0 && tokens ? 'took' : 'cost'} {range} in {cost.runs === 1 ? 'the last run' : `the last ${countWords(cost.runs, 'run')}`} of this project. More posts kept cost more.
    </p>
  );
}

/** What can be said where no earlier run tells. */
function NothingBefore({ what, choice, length, digest }: { what: string; choice: string; length: DigestLength; digest: DigestPromptView | null }) {
  // The writer's share is known from the length alone, at a full budget of posts.
  const chosen = choice === DIGEST ? digest?.choices.find((c) => c.length === length) : undefined;
  const writing = chosen && writingWords(chosen);
  return (
    <p className="max-w-md text-[12.5px] text-muted xl:text-right">
      {writing ? `${writing}; reading the posts comes on top and depends on how many are kept.` : `${what}’s cost can’t be known before the walk: it depends on the posts kept.`}
    </p>
  );
}
