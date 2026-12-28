// What the page of a repeated analysis knows about what is new (#164): asked for again whenever the
// findings or their exclusions change, and while an answer to what changed is being written.

import { useEffect, useRef, useState } from 'react';
import { api, loadFailure } from '../api';
import { follow } from '../runs/follow';
import { useFollow } from '../runs/useFollow';
import { newsApi, type ChangePrice, type NewsResponse } from './api';
import { notWritten } from '../../shared/findingNews';
import type { AnalysisView } from '../../shared/questions';

export interface News extends NewsResponse {
  price: ChangePrice | string | undefined;
  writing: boolean;
  error: string | null;
  onSince: (id: string) => void;
  onWrite: () => void;
  /** There is nothing to show, because the server couldn't say; `error` has why. */
  notLoaded?: boolean;
}

export function useNews(a: AnalysisView): News | null {
  const [since, setSince] = useState<string>();
  const [shown, setShown] = useState<NewsResponse | null>(null);
  const [price, setPrice] = useState<ChangePrice | string>();
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // By the rule of all that is followed: asked again after a failure, and no answer replaces a later one.
  const { ask } = useFollow(
    () => {
      setError(null);
      return {
        read: () => newsApi.view(a.id, since),
        show: (next) => {
          setShown(next);
          setError(null);
          // Nothing goes on by itself: the run that writes is followed below.
          return false;
        },
        fail: (err) => setError(loadFailure(err)),
        every: 2000,
      };
    },
    [a.id, since],
  );
  // Asked again when the analysis changed; the first question is asked above.
  const about = `${a.status} ${a.findings} ${a.excluded}`;
  const askedAbout = useRef(about);
  useEffect(() => {
    if (askedAbout.current === about) return;
    askedAbout.current = about;
    void ask();
  }, [about]);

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
        if (run.status !== 'running') void ask();
        // Until the news say that it ended: only they change what the page shows, and an answer about
        // them that was asked for before the end may still say that it runs.
        return true;
      },
      // Asked again in a moment.
      fail: () => {},
      every: 1500,
      goesOn: true,
    }).stop;
  }, [writingRun]);

  if (!shown || (!shown.news && shown.answers.length === 0)) {
    if (!error) return null;
    return { news: null, answers: [], runs: null, price: undefined, writing: false, error, notLoaded: true, onSince: setSince, onWrite: () => {} };
  }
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
        .then(() => ask())
        .catch((err) => setError(loadFailure(err)))
        .finally(() => setStarting(false));
    },
  };
}
