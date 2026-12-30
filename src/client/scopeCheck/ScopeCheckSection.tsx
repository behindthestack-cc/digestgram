// The scope check's part of the form of a question. It never holds the start up: nothing of the form
// waits for it.

import React, { useEffect, useRef, useState } from 'react';
import { Scale } from 'lucide-react';
import { api } from '../api';
import { useOnClaude } from '../claudeModels';
import { Button, Callout, formatNumber, formatUsd } from '../ui';
import { follow } from '../runs/follow';
import { latestOnly } from '../selection/latestOnly';
import { AUTO_CHECK_PAUSE_MS } from '../../shared/scopeSettings';
import type { CheckSwitch } from '../../shared/linkedCheck';
import type { Column } from '../../shared/questions';
import type { ScopeCheckView, ScopeEstimate } from '../../shared/scopeCheck';
import { withExpected } from '../../shared/subscription';
import { NONE_FOR_COMMENTS } from '../../shared/checkWords';
import { ScopeCheckCard } from './ScopeCheckCard';
import { scopeApi, type CheckBody } from './api';
import { costWords, wantsAgain } from './words';

const PAUSE = 500;
const POLL_MS = 1000;

/** What a check depends on: a column's name isn't sent. */
const askedBy = ({ question, columns }: CheckBody): string => JSON.stringify([question.trim(), columns.map((c) => [c.type, c.description, c.values])]);

interface Found {
  /** `askedBy` of the form that it was looked up for. */
  asked: string;
  check: ScopeCheckView | null;
  matches: boolean;
  estimate: ScopeEstimate | null;
}

export function StartButton({
  estimate,
  again,
  busy,
  atMost,
  onStart,
}: {
  estimate: ScopeEstimate | null;
  again: boolean;
  busy: boolean;
  /** Instead of the estimate, which costs time: the check's limit, where it doesn't start by itself. */
  atMost?: number;
  onStart: () => void;
}) {
  return (
    <div className="space-y-1">
      <Button type="button" className="max-w-full text-left whitespace-normal!" loading={busy} icon={<Scale className="h-4 w-4" />} onClick={onStart}>
        {again ? 'Check this question' : 'Check whether this question fits the selection'} · {atMost === undefined ? costWords(estimate) : withExpected(`at most ${formatUsd(atMost)}`, estimate ?? {})}
      </Button>
      {estimate?.readsUpTo ? (
        <p className="text-[12.5px] text-muted">A second model then reads up to {formatNumber(estimate.readsUpTo)} of them.</p>
      ) : null}
      {estimate?.blocked ? <p className="text-[12.5px] text-warn">{estimate.blocked}</p> : null}
    </div>
  );
}

export const TIME_WORDS = 'A check usually takes about a minute. Your question can be asked without waiting for it.';
export const CITED_WORDS = 'No scope check: this question reads only the posts the result cites, whatever the selection left out.';

export function CheckBox({ on, onToggle }: { on: boolean; onToggle: (on: boolean) => void }) {
  return (
    <label className="flex items-center gap-2 text-[13px] text-ink">
      <input type="checkbox" checked={on} onChange={(e) => onToggle(e.target.checked)} />
      Check whether the question fits
    </label>
  );
}

export function ScopeCheckSection({
  selectionId,
  question,
  columns,
  postQuestion,
  suggesting = false,
  cited = false,
  aboutComments = false,
  on = true,
  onToggle = () => {},
  onlyCommented,
}: {
  selectionId: string;
  question: string;
  columns: Column[];
  /** A sentence the user wrote for an earlier check of this question (#149). */
  postQuestion?: string;
  /** Columns are being suggested: nothing starts by itself meanwhile. */
  suggesting?: boolean;
  /** The question reads only cited posts: it gets no check. */
  cited?: boolean;
  /** The prompt needs comments: the check starts by hand only. */
  aboutComments?: boolean;
  /** The tick box for this one question. */
  on?: boolean;
  onToggle?: (on: boolean) => void;
  /** The question reads only the posts with the chosen comments. */
  onlyCommented?: boolean;
}) {
  const body: CheckBody = { question, columns, ...(postQuestion ? { postQuestion } : {}) };
  const key = JSON.stringify(body);
  const [found, setFound] = useState<Found | null>(null);
  const [switches, setSwitches] = useState<CheckSwitch | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    scopeApi.switch(selectionId).then(setSwitches, () => {});
  }, [selectionId]);
  const automatic = on && !aboutComments && switches?.automatic === true;
  const automaticRef = useRef(automatic);
  automaticRef.current = automatic;
  // On the subscription the button's limit is only Jev's part, so the tokens are worked out too.
  const onClaude = useOnClaude();
  const onClaudeRef = useRef(onClaude);
  onClaudeRef.current = onClaude;
  /** How many newer states of the check came without a lookup: from the clock, or from the user's answer about a post. */
  const newer = useRef(0);
  const showNewer = (c: ScopeCheckView) => {
    newer.current++;
    // The form may have found another check meanwhile.
    setFound((f) => (f && f.check?.id === c.id ? { ...f, check: c } : f));
  };
  const asker = useRef<ReturnType<typeof latestOnly<string, Found & { before: number }>> | null>(null);
  asker.current ??= latestOnly(
    async (asked: string) => {
      const sent = JSON.parse(asked) as CheckBody;
      const before = newer.current;
      const [a, b] = await Promise.all([
        scopeApi.find(selectionId, sent),
        // Where the check is off, nothing is worked out for a button nobody asked about.
        automaticRef.current || onClaudeRef.current ? scopeApi.estimate(selectionId, sent).catch(() => null) : Promise.resolve(null),
      ]);
      return { asked: askedBy(sent), check: a.check, matches: a.matches, estimate: b?.estimate ?? null, before };
    },
    ({ before, ...answer }) => {
      // Of the same check, a lookup asked for earlier would take back the end, or the user's answer.
      const late = before < newer.current;
      setFound((f) => (late && f?.check && f.check.id === answer.check?.id ? { ...answer, check: f.check } : answer));
    },
    () => setFound(null),
    PAUSE,
  );
  // The start by itself, some seconds after the last change. The server decides whether it starts.
  const starter = useRef<ReturnType<typeof latestOnly<string, unknown>> | null>(null);
  starter.current ??= latestOnly(
    async (asked: string) => {
      await scopeApi.auto(selectionId, JSON.parse(asked) as CheckBody);
      setAgain((n) => n + 1);
    },
    () => {},
    () => {},
    AUTO_CHECK_PAUSE_MS,
  );
  const written = question.trim() !== '';
  const wanted = written && !cited && switches !== null && !switches.jevOff && switches.skipped === null;
  useEffect(() => {
    if (wanted) asker.current!.ask(key);
  }, [key, wanted, again, automatic, onClaude]);
  useEffect(() => {
    if (wanted && automatic && !suggesting) starter.current!.ask(key);
    else starter.current!.stop();
  }, [key, wanted, automatic, suggesting]);
  useEffect(
    () => () => {
      asker.current!.stop();
      starter.current!.stop();
    },
    [],
  );
  const check = found?.check ?? null;
  const running = check?.status === 'running';
  useEffect(() => {
    if (!running) return;
    return follow({
      read: () => scopeApi.check(check.id).then((r) => r.check),
      show: (c) => {
        showNewer(c);
        return c.status === 'running';
      },
      fail: () => {},
      every: POLL_MS,
      goesOn: true,
    }).stop;
  }, [running, check?.id]);

  if (!switches || switches.jevOff || !written) return null;
  if (cited) return <p className="text-[12.5px] text-muted">{CITED_WORDS}</p>;
  if (switches.skipped !== null) return <p className="text-[12.5px] break-words text-muted">{switches.skipped}</p>;
  // While a change is looked up, the result on the page is that of an earlier question.
  const current = found?.asked === askedBy(body);
  const matches = current && found.matches;
  const start = async () => {
    setBusy(true);
    setError(null);
    setCancelling(false);
    try {
      await scopeApi.start(selectionId, body);
      setAgain((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const cancel = () => {
    setCancelling(true);
    api.cancelRun(check!.runId).catch((err: Error) => {
      setCancelling(false);
      setError(err.message);
    });
  };
  const toggle = (to: boolean) => {
    onToggle(to);
    // Nobody waits any more for what it would still ask.
    if (!to && running && matches) cancel();
  };
  // A finished check for this question needs no button; one that failed or that no second model read is tried again.
  const offer = !(matches && check && !wantsAgain(check));
  return (
    <div className="space-y-2" data-scope-check>
      {!switches.automatic ? null : aboutComments ? <p className="text-[12.5px] text-muted">{NONE_FOR_COMMENTS}</p> : <CheckBox on={on} onToggle={toggle} />}
      {check ? <ScopeCheckCard check={check} matches={matches} cancelling={cancelling} onCancel={cancel} onlyCommented={onlyCommented} onJudged={showNewer} /> : null}
      {running ? <p className="text-[12.5px] text-muted">{TIME_WORDS}</p> : null}
      {offer && found ? <StartButton estimate={current ? found.estimate : null} atMost={automatic ? undefined : switches.limitUsd} again={check !== null} busy={busy} onStart={() => void start()} /> : null}
      {error ? <p className="text-[12.5px] break-words text-muted">{error}</p> : null}
    </div>
  );
}
