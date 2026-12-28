// The steps of a refresh with their states and results; the run pages have the details (#161).

import React, { useState } from 'react';
import { loadFailure } from '../api';
import { Button, Callout, Card, CardHeader, Pill, Spinner, formatDateTime } from '../ui';
import { useFollow } from '../runs/useFollow';
import { NotLoaded } from '../runs/NotLoaded';
import { refreshApi } from './api';
import { askWords, originName } from './words';
import type { RefreshStepView, RefreshView, StepState } from '../../shared/refresh';

const WORDS: Record<StepState, [string, 'ok' | 'warn' | 'neutral' | 'accent' | 'bad']> = {
  waiting: ['to come', 'neutral'],
  running: ['going on', 'accent'],
  asking: ['waits for you', 'warn'],
  done: ['done', 'ok'],
  failed: ['failed', 'bad'],
  cancelled: ['cancelled', 'warn'],
};

const HEADLINE = {
  running: 'Refreshing',
  asking: 'The refresh waits for your answer',
  stopped: 'The refresh stopped',
  done: 'The refresh is done',
} as const;

const RESULT: Record<string, string> = { collection: 'collection', selection: 'selection', analysis: 'analysis', digest: 'digest', commentSet: 'comments' };

export function RefreshPage({ id }: { id: string }) {
  const [view, setView] = useState<RefreshView | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Why the refresh isn't there yet. */
  const [failure, setFailure] = useState<Error | null>(null);
  // Goes on asking where the server doesn't answer: it may be starting again.
  const { ask } = useFollow(
    () => ({
      read: () => refreshApi.view(id),
      show: (v) => {
        setView(v);
        setError(null);
        return v.state === 'running';
      },
      fail: (err) => {
        setFailure(err);
        setError(loadFailure(err));
      },
      every: 1500,
    }),
    [id],
  );

  if (!view) return failure ? <NotLoaded failure={failure} /> : <Spinner />;
  const act = async (what: () => Promise<unknown>) => {
    setError(null);
    try {
      await what();
      // After a button the page says the server's own words.
      await ask((err) => setError(err.message));
    } catch (err) {
      setError((err as Error).message);
    }
  };
  return <RefreshState view={view} error={error} onGoOn={(walk) => void act(() => refreshApi.goOn(id, walk))} onCancel={() => void act(() => refreshApi.cancel(id))} />;
}

export function RefreshState({ view, error, onGoOn, onCancel }: {
  view: RefreshView;
  error: string | null;
  onGoOn: (walk?: 'again' | 'incomplete') => void;
  onCancel: () => void;
}) {
  const open = view.steps.find((s) => s.state !== 'done');
  const made = view.steps.filter((s) => s.result?.kind === 'collection').at(-1);

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <header>
        <p className="text-[11.5px] font-semibold tracking-wider text-muted uppercase">
          <a className="hover:text-accent" href={`#/project/${view.projectId}`}>
            {view.projectName || 'project'}
          </a>{' '}
          · refresh
        </p>
        <h1 className="text-[22px] font-semibold tracking-tight text-ink">{HEADLINE[view.state]}</h1>
        <p className="mt-0.5 text-[12.5px] text-muted">
          Of{' '}
          {view.of.there ? (
            <a className="text-accent underline" href={`#/collection/${view.of.id}`}>
              {originName(view.of)}
            </a>
          ) : (
            `${originName(view.of)}, since deleted`
          )}
          , started {formatDateTime(view.createdAt)}
        </p>
      </header>

      {view.state === 'done' && made?.result ? (
        <Callout tone="accent">
          <a className="text-accent underline" href={`#/collection/${made.result.id}`}>
            Open the new collection
          </a>
          {view.of.there ? (
            <>
              {' · '}
              <a className="text-accent underline" href={`#/changes/${view.of.id}/${made.result.id}`}>
                What changed
              </a>
            </>
          ) : null}
        </Callout>
      ) : null}

      {view.state === 'asking' && open?.price ? (
        <Callout tone="warn" title={<span dir="auto">{open.label}</span>}>
          <p>{askWords(open.price)} Nothing was spent on this step yet.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => onGoOn()}>
              Go on
            </Button>
            <Button onClick={onCancel}>Cancel the step</Button>
          </div>
        </Callout>
      ) : null}

      {view.state === 'stopped' && open ? (
        <Callout tone="warn" title={<span dir="auto">{open.label}</span>}>
          <p className="break-words">{open.error ?? (open.state === 'cancelled' ? 'This step was cancelled.' : 'This step wasn’t started: the server stopped before it.')}</p>
          <p>
            What is done stays, and nothing that was paid for is paid for again.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {open.walkBrokeOff ? (
              <>
                <Button variant="primary" onClick={() => onGoOn('again')}>
                  Walk again
                </Button>
                <Button onClick={() => onGoOn('incomplete')}>Go on with the incomplete collection</Button>
              </>
            ) : (
              <Button variant="primary" onClick={() => onGoOn()}>
                Go on
              </Button>
            )}
          </div>
        </Callout>
      ) : null}
      {error ? <Callout tone="bad">{error}</Callout> : null}

      <Card>
        <CardHeader
          title="Steps"
          action={
            view.state === 'running' ? (
              <Button size="sm" onClick={onCancel}>
                Cancel
              </Button>
            ) : null
          }
        />
        <ol className="divide-y divide-rule">
          {view.steps.map((s) => (
            <Step key={s.number} step={s} />
          ))}
        </ol>
      </Card>
    </div>
  );
}

function Step({ step: s }: { step: RefreshStepView }) {
  const [words, tone] = WORDS[s.state];
  const link = s.result && s.result.kind !== 'commentSet' ? `#/${s.result.kind}/${s.result.id}` : s.result ? `#/comments/${s.result.id}` : null;
  return (
    <li className="px-5 py-3">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 text-[13.5px] break-words text-ink" dir="auto">
          {s.label}
        </p>
        <Pill tone={tone}>{words}</Pill>
      </div>
      {s.notes.map((note, i) => (
        <p key={i} className="text-[12.5px] break-words text-muted">
          {note}
        </p>
      ))}
      <p className="text-[12.5px] text-muted">
        {link ? (
          <a className="mr-3 text-accent underline" href={link}>
            Open the {RESULT[s.result!.kind]}
          </a>
        ) : null}
        {s.runId ? (
          <a className="text-accent underline" href={`#/run/${s.runId}`}>
            See the run
          </a>
        ) : null}
      </p>
    </li>
  );
}
