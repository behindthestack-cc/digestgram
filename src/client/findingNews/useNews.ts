// What the page of a repeated analysis knows about what is new (#164): asked for again whenever the
// findings or their exclusions change, and while an answer to what changed is being written.

import { useCallback, useEffect, useState } from 'react';
import { api, loadFailure } from '../api';
import { newsApi, type ChangePrice, type NewsResponse } from './api';
import type { AnalysisView } from '../../shared/questions';

export interface News extends NewsResponse {
  price: ChangePrice | string | undefined;
  writing: boolean;
  error: string | null;
  onSince: (id: string) => void;
  onWrite: () => void;
}

export function useNews(a: AnalysisView): News | null {
  const [since, setSince] = useState<string>();
  const [shown, setShown] = useState<NewsResponse | null>(null);
  const [price, setPrice] = useState<ChangePrice | string>();
  const [runId, setRunId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setShown(await newsApi.view(a.id, since));
    } catch (err) {
      setError(loadFailure(err));
    }
  }, [a.id, since]);
  useEffect(() => void load(), [load, a.status, a.findings, a.excluded]);

  const compared = shown?.news && !shown.news.differs.length ? shown.news.since.id : null;
  useEffect(() => {
    setPrice(undefined);
    if (!compared) return;
    let going = true;
    newsApi
      .price(a.id, compared)
      .then((p) => going && setPrice(p))
      // Why there is nothing to write, in the server's words.
      .catch((err) => going && setPrice(loadFailure(err)));
    return () => {
      going = false;
    };
  }, [a.id, compared, a.excluded]);

  useEffect(() => {
    if (!runId) return;
    const timer = setInterval(async () => {
      const { run } = await api.run(runId);
      if (run.status === 'running') return;
      setRunId(null);
      if (run.status !== 'done') setError(run.error ?? 'What changed couldn’t be written.');
      void load();
    }, 1500);
    return () => clearInterval(timer);
  }, [runId, load]);

  if (!shown || (!shown.news && shown.answers.length === 0)) return null;
  return {
    ...shown,
    price,
    writing: runId !== null,
    error,
    onSince: setSince,
    onWrite: () => {
      setError(null);
      newsApi
        .write(a.id, compared!)
        .then((r) => setRunId(r.runId))
        .catch((err) => setError(loadFailure(err)));
    },
  };
}
