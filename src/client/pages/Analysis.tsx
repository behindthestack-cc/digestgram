// The page of a question asked of a selection, at #/analysis/<id>.

import React, { useEffect, useRef, useState } from 'react';
import { api, loadFailure } from '../api';
import { Callout, Spinner } from '../ui';
import { ResultCheck } from '../scopeCheck/ResultCheck';
import { readsOnlyCommented } from '../../shared/checkWords';
import { AnalysisBody } from '../questions/AnalysisBody';
import { useFindingView } from '../questions/useFindingView';
import { analysisOverTable } from '../questions/overTable';
import { writtenBeforeDays } from '../../shared/dayMark';
import { useIncompleteInput } from '../warnings/useIncompleteInput';
import type { ChoiceRequest } from '../../shared/findingChoice';
import type { CostRange } from '../../shared/questionForm';
import { navigate } from '../navigation/route';
import { useFollow } from '../runs/useFollow';
import { listen, withEvent, type Listening } from '../runs/runEvents';
import { NotLoaded } from '../runs/NotLoaded';
import type { AnalysisView, FindingView } from '../../shared/questions';
import type { RunEvent, RunSummary } from '../../shared/types';

export function AnalysisPage({ id, finding, prefix = '', stacked = false }: { id: string; finding?: number; prefix?: string; stacked?: boolean }) {
  const view = useFindingView(prefix);
  const [choosing, setChoosing] = useState(false);
  const [rewriting, setRewriting] = useState(false);
  const [rewriteCost, setRewriteCost] = useState<CostRange | null>();
  const [shown, setShown] = useState<{ analysis: AnalysisView; findings: FindingView[]; run: RunSummary | null } | null>(null);
  const [events, setEvents] = useState<RunEvent[]>([]);
  const [error, setError] = useState<string | null>(null);
  /** Why the analysis isn't there yet. */
  const [failure, setFailure] = useState<Error | null>(null);
  const stream = useRef<Listening>(undefined);
  const [cancelling, setCancelling] = useState(false);
  const [asking, setAsking] = useState(false);
  const [readingMissing, setReadingMissing] = useState(false);
  const [readingCost, setReadingCost] = useState<CostRange | null>();

  // Only its exclusion changes on a finding, so they are fetched again only when there are more or when
  // others are excluded, as from another tab: there can be thousands.
  const known = useRef<FindingView[]>([]);

  const { ask: load } = useFollow(
    () => ({
      read: async () => {
        const { analysis } = await api.analysis(id);
        const [findings, run] = await Promise.all([
          analysis.findings === known.current.length && analysis.excluded === known.current.filter((f) => f.excluded).length ? known.current : api.findings(id).then((r) => r.findings),
          analysis.runId ? api.run(analysis.runId).then((r) => r.run) : null,
        ]);
        return { analysis, findings, run };
      },
      // Only here is anything kept: an answer that is dropped leaves no trace.
      show: ({ analysis, findings, run }) => {
        known.current = findings;
        setShown({ analysis: analysisOverTable(analysis, findings), findings, run });
        setError(null);
        // Asked again while it runs, so that findings come in.
        if (analysis.status !== 'running') return false;
        stream.current?.answered();
        return true;
      },
      fail: (err) => {
        setFailure(err);
        setError(loadFailure(err));
      },
      every: 2000,
      sinceAnswer: true,
    }),
    [id],
  );

  const running = shown?.analysis.status === 'running';
  const runId = shown?.analysis.runId;

  useEffect(() => {
    if (!running || !runId) return;
    return (stream.current = listen(runId, (ev) => setEvents((prev) => withEvent(prev, ev)), () => void load()));
  }, [running, runId]);

  // The events of an earlier job of this analysis aren't those of the one that runs now.
  useEffect(() => setEvents([]), [runId]);

  // Asked for whenever what is missing changes.
  const unread = shown && !running ? shown.analysis.posts - shown.analysis.postsRead : 0;
  useEffect(() => {
    setReadingCost(undefined);
    if (unread === 0) return;
    let going = true;
    api
      .missingPartsCost(id)
      .then((r) => going && setReadingCost(r))
      .catch(() => going && setReadingCost(null));
    return () => {
      going = false;
    };
  }, [id, unread]);

  // Asked for while the page offers to write the answer again.
  const since = (shown?.analysis.excludedSince ?? 0) + (shown?.analysis.takenBackSince ?? 0);
  const beforeDays = shown ? writtenBeforeDays(shown.analysis.answer, shown.findings) : false;
  const excluded = shown?.analysis.excluded ?? 0;
  useEffect(() => {
    setRewriteCost(undefined);
    if (since === 0 && !beforeDays) return;
    let going = true;
    api
      .rewriteCost(id)
      .then((r) => going && setRewriteCost(r))
      .catch(() => going && setRewriteCost(null));
    return () => {
      going = false;
    };
  }, [id, since, beforeDays, excluded]);

  // Two analyses side by side are of one selection: it is said over the first of them only.
  const gap = useIncompleteInput(!stacked || prefix === 'a.' ? shown?.analysis.selectionId : null);

  if (!shown) return failure ? <NotLoaded failure={failure} /> : <Spinner />;

  const cancel = async () => {
    if (!runId) return;
    setCancelling(true);
    try {
      await api.cancelRun(runId);
    } catch (err) {
      setError((err as Error).message);
      setCancelling(false);
    }
  };

  const write = async () => {
    setAsking(true);
    setCancelling(false);
    try {
      await api.writeAnswer(id);
      await load();
    } catch (err) {
      // It may be written already, from another tab: show what is there, and why it wasn't asked for.
      await load();
      setError((err as Error).message);
    }
    setAsking(false);
  };

  const exclude = async (excluded: boolean, numbers: number[], reason?: string) => {
    try {
      const { changed } = await api.setExcluded(id, excluded, numbers, reason);
      const touched = new Set(numbers);
      // Put into the findings that are here, so that they aren't all fetched again.
      known.current = known.current.map((f) =>
        touched.has(f.number) ? { ...f, excluded, excludedReason: excluded ? (reason === undefined ? f.excludedReason : reason.trim() || null) : null } : f,
      );
      await load();
      return changed;
    } catch (err) {
      setError((err as Error).message);
      return [];
    }
  };

  const rewrite = async () => {
    setRewriting(true);
    try {
      const { analysisId } = await api.writeAgain(id);
      navigate(`analysis/${analysisId}`);
    } catch (err) {
      setError((err as Error).message);
    }
    setRewriting(false);
  };

  const choose = async (request: ChoiceRequest) => {
    setChoosing(true);
    try {
      const { selectionId } = await api.selectionFromFindings(id, request);
      navigate(`selection/${selectionId}`);
    } catch (err) {
      setError((err as Error).message);
    }
    setChoosing(false);
  };

  const readMissing = async () => {
    setReadingMissing(true);
    setCancelling(false);
    try {
      await api.readMissingParts(id);
      await load();
    } catch (err) {
      await load();
      setError((err as Error).message);
    }
    setReadingMissing(false);
  };

  return (
    <>
      {error ? <Callout tone="bad">{error}</Callout> : null}
      <AnalysisBody
        check={<ResultCheck of="analyses" id={id} onlyCommented={shown ? readsOnlyCommented(shown.analysis) : false} />}
        gap={gap}
        {...shown}
        events={events}
        cancelling={cancelling}
        onCancel={() => void cancel()}
        writing={asking}
        onWrite={() => void write()}
        reading={readingMissing}
        readingCost={readingCost}
        onReadMissing={() => void readMissing()}
        focus={finding}
        view={view}
        stacked={stacked}
        choosing={choosing}
        onChoose={(request) => void choose(request)}
        onExclude={(numbers, reason) => exclude(true, numbers, reason)}
        onInclude={(numbers) => exclude(false, numbers)}
        rewriting={rewriting}
        onRewrite={() => void rewrite()}
        rewriteCost={rewriteCost}
        onDeleted={() => navigate(`selection/${shown.analysis.selectionId}`)}
      />
    </>
  );
}
