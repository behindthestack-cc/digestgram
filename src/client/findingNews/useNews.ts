// What the page of a repeated analysis knows about what is new (#164): asked for again whenever the
// findings or their exclusions change, and while an answer to what changed is being written.

import { useCallback, useEffect, useRef, useState } from 'react';
import { api, loadFailure } from '../api';
import { follow } from '../runs/follow';
import { newsApi, type ChangePrice, type NewsResponse } from './api';
import { notWritten } from '../../shared/findingNews';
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
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The answer to an earlier question must not replace that to a later one. */
  const asked = useRef(0);

  const load = useCallback(async () => {
    const own = ++asked.current;
    try {
      const next = await newsApi.view(a.id, since);
      if (own === asked.current) setShown(next);
    } catch (err) {
      if (own === asked.current) setError(loadFailure(err));
    }
  }, [a.id, since]);
  useEffect(() => void load(), [load, a.status, a.findings, a.excluded]);

  const compared = shown?.news && !shown.news.notCompared ? shown.news.since.id : null;
  useEffect(() => {
    setPrice(undefined);
    if (!compared) return;
    let going = true;
    newsApi
      .price(a.id, compared)
      // Why there is nothing to write, in the server's words.
      .then((p) => going && setPrice('nothing' in p ? p.nothing : p))
      .catch((err) => going && setPrice(loadFailure(err)));
    return () => {
      going = false;
    };
  }, [a.id, compared, a.excluded]);

  // The server says whether one is being written, so that a page opened meanwhile knows it too.
  const runs = shown?.runs ?? null;
  const writingRun = runs?.status === 'running' ? runs.id : null;
  useEffect(() => {
    if (!writingRun) return;
    return follow({
      read: () => api.run(writingRun),
      show: ({ run }) => {
        if (run.status !== 'running') void load();
        // Until the news say so too: were it the run that ends it, one failed loading would leave "writing" for good.
        return true;
      },
      // Asked again in a moment.
      fail: () => {},
      every: 1500,
      goesOn: true,
    }).stop;
  }, [writingRun, load]);

  if (!shown || (!shown.news && shown.answers.length === 0)) return null;
  return {
    ...shown,
    price,
    writing: starting || writingRun !== null,
    error: error ?? (runs?.status === 'failed' ? notWritten(runs.error) : runs?.status === 'cancelled' ? 'Writing what changed was cancelled.' : null),
    onSince: setSince,
    onWrite: () => {
      setError(null);
      setStarting(true);
      newsApi
        .write(a.id, compared!)
        .then(load)
        .catch((err) => setError(loadFailure(err)))
        .finally(() => setStarting(false));
    },
  };
}
