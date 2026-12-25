// The scope check's part of the form of a question. It never holds the start up: nothing of the form
// waits for it.

import React, { useEffect, useRef, useState } from 'react';
import { Scale } from 'lucide-react';
import { api } from '../api';
import { Button, Callout, formatNumber } from '../ui';
import { latestOnly } from '../selection/latestOnly';
import type { Column } from '../../shared/questions';
import type { ScopeCheckView, ScopeEstimate } from '../../shared/scopeCheck';
import { ScopeCheckCard } from './ScopeCheckCard';
import { scopeApi, type CheckBody } from './api';
import { costWords } from './words';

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

export function StartButton({ estimate, again, busy, onStart }: { estimate: ScopeEstimate | null; again: boolean; busy: boolean; onStart: () => void }) {
  return (
    <div className="space-y-1">
      <Button type="button" className="max-w-full text-left whitespace-normal!" loading={busy} icon={<Scale className="h-4 w-4" />} onClick={onStart}>
        {again ? 'Check this question' : 'Check whether this question fits the selection'} · {costWords(estimate)}
      </Button>
      {estimate?.readsUpTo ? (
        <p className="text-[12.5px] text-muted">A second model then reads up to {formatNumber(estimate.readsUpTo)} of them.</p>
      ) : null}
      {estimate?.blocked ? <p className="text-[12.5px] text-warn">{estimate.blocked}</p> : null}
    </div>
  );
}

export function ScopeCheckSection({
  selectionId,
  question,
  columns,
  postQuestion,
  onlyCommented,
}: {
  selectionId: string;
  question: string;
  columns: Column[];
  /** A sentence the user wrote for an earlier check of this question (#149). */
  postQuestion?: string;
  /** The question reads only the posts with the chosen comments. */
  onlyCommented?: boolean;
}) {
  const body: CheckBody = { question, columns, ...(postQuestion ? { postQuestion } : {}) };
  const key = JSON.stringify(body);
  const [found, setFound] = useState<Found | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [again, setAgain] = useState(0);
  const asker = useRef<ReturnType<typeof latestOnly<string, Found>> | null>(null);
  asker.current ??= latestOnly(
    async (asked: string) => {
      const sent = JSON.parse(asked) as CheckBody;
      const [a, b] = await Promise.all([scopeApi.find(selectionId, sent), scopeApi.estimate(selectionId, sent).catch(() => null)]);
      return { asked: askedBy(sent), check: a.check, matches: a.matches, estimate: b?.estimate ?? null };
    },
    (answer) => setFound(answer),
    () => setFound(null),
    PAUSE,
  );
  const written = question.trim() !== '';
  useEffect(() => {
    if (written) asker.current!.ask(key);
  }, [key, written, again]);
  useEffect(() => () => asker.current!.stop(), []);
  const check = found?.check ?? null;
  const running = check?.status === 'running';
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      scopeApi.check(check.id).then(
        (r) => setFound((f) => (f && f.check?.id === r.check.id ? { ...f, check: r.check } : f)),
        () => {},
      );
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [running, check?.id]);

  if (!written) return null;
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
  // A finished check for this question needs no button; a failed or cancelled one is tried again.
  const offer = !(matches && (running || (check?.status === 'done' && check.measurement.state === 'measured')));
  return (
    <div className="space-y-2" data-scope-check>
      {check ? <ScopeCheckCard check={check} matches={matches} cancelling={cancelling} onCancel={cancel} onlyCommented={onlyCommented} /> : null}
      {offer && found ? <StartButton estimate={current ? found.estimate : null} again={check !== null} busy={busy} onStart={() => void start()} /> : null}
      {error ? <Callout tone="bad">{error}</Callout> : null}
    </div>
  );
}
