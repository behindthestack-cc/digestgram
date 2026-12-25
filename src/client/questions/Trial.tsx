// The trial of a question (#110), in the form: a button, and below it what the drawn posts gave. The
// question stays in view above, so that it can be changed and tried again.

import React, { useEffect, useRef, useState } from 'react';
import { Ban, FlaskConical } from 'lucide-react';
import { api, ApiError } from '../api';
import { Button, Callout, formatDay, formatNumber } from '../ui';
import { countWords } from '../../shared/words';
import { trialWarning, unverifiedWarning } from '../../shared/warnings';
import { Warnings } from '../warnings/Warnings';
import { TRIAL_POSTS, type TrialPost, type TrialView } from '../../shared/trials';
import { OriginNames } from '../posts/OriginNames';
import { Findings } from './Findings';

const POLL_MS = 1000;
/** Posts longer than this are folded. */
const FOLDED = 280;

/** The trial with this id, asked again while it reads; null without one, or when it isn't kept any more. */
export function useTrial(id: string | null, onGone: () => void): { trial: TrialView | null; failed: string | null } {
  const [loaded, setLoaded] = useState<TrialView | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    if (!id) return;
    let over = false;
    let timer: ReturnType<typeof setTimeout>;
    const ask = () =>
      api.trial(id).then(
        ({ trial }) => {
          if (over) return;
          setFailed(null);
          setLoaded(trial);
          if (trial.status === 'running') timer = setTimeout(ask, POLL_MS);
        },
        (err: Error) => {
          if (over) return;
          if (err instanceof ApiError && err.status === 404) return onGone();
          setFailed(err.message);
          timer = setTimeout(ask, POLL_MS);
        },
      );
    void ask();
    return () => {
      over = true;
      clearTimeout(timer);
    };
  }, [id]);
  return { trial: id && loaded?.id === id ? loaded : null, failed };
}

export function TrialButtons({
  cost,
  posts,
  all,
  trial,
  draw,
  busy,
  onTry,
  onOthers,
}: {
  /** What a trial costs, in words. */
  cost: string;
  /** How many posts it would read. */
  posts: number;
  /** Whether that is every post of the selection. */
  all: boolean;
  trial: TrialView | null;
  /** The number typed or drawn, which the next trial takes. */
  draw: string;
  busy: boolean;
  onTry: () => void;
  onOthers: () => void;
}) {
  const same = trial !== null && draw.trim() === String(trial.draw);
  const icon = <FlaskConical className="h-4 w-4" />;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button type="button" className="max-w-full text-left whitespace-normal!" loading={busy} icon={icon} onClick={onTry}>
          {same ? 'Try again on the same posts' : `Try it on ${all ? (posts === 1 ? 'the ' : 'all ') : ''}${countWords(posts, 'post')}`} · {cost}
        </Button>
        {same && !all ? (
          <Button type="button" disabled={busy} onClick={onOthers}>
            Try on {TRIAL_POSTS} others
          </Button>
        ) : null}
      </div>
      {trial === null ? (
        <p className="text-[12.5px] text-muted">
          A trial shows whether the question works before you pay for {all ? 'the written answer' : 'all posts'}: what it finds, and which posts
          give nothing.{all ? '' : ' It has no written answer.'}
        </p>
      ) : null}
    </div>
  );
}

function SilentPost({ post }: { post: TrialPost }) {
  const long = [...post.text].length > FOLDED;
  const snippet = long ? `${[...post.text].slice(0, FOLDED).join('')}…` : post.text;
  const text = 'break-words whitespace-pre-wrap text-ink [overflow-wrap:anywhere]';
  return (
    <li className="space-y-1 p-3">
      <p className="text-[12px] text-muted">
        <bdi>{post.channel}</bdi> · {formatDay(post.date)}
        {post.origins?.length ? (
          <>
            {' · from '}
            <OriginNames names={post.origins} />
          </>
        ) : null}
        {post.url ? (
          <>
            {' · '}
            <a className="text-accent underline" href={post.url} target="_blank" rel="noreferrer">
              Open post
            </a>
          </>
        ) : null}
      </p>
      {long ? (
        <details className="group text-[13px]">
          <summary className="cursor-pointer list-none">
            <span dir="auto" className={`block group-open:hidden ${text}`}>
              {snippet}
            </span>
            <span className="text-accent underline group-open:hidden">Show all</span>
            <span className="hidden text-accent underline group-open:inline">Show less</span>
          </summary>
          <p dir="auto" className={text}>
            {post.text}
          </p>
        </details>
      ) : (
        <p dir="auto" className={`text-[13px] ${text}`}>
          {post.text}
        </p>
      )}
    </li>
  );
}

/** How many of the posts that were read gave findings; `postsWithFindings` is what warnings start from. */
function countSentence({ posts, postsRead, postsWithFindings, comments }: TrialView): string | null {
  if (postsRead === 0) return null;
  const read = postsRead === posts ? `the ${countWords(posts, 'post')}` : `the ${countWords(postsRead, 'post')} read`;
  if (!comments) return postsWithFindings === 0 ? `None of ${read} gave a finding.` : `${formatNumber(postsWithFindings)} of ${read} gave findings.`;
  const gave = postsWithFindings === 0 ? `None of ${read} gave a finding, nor did a comment` : `${formatNumber(postsWithFindings)} of ${read} gave findings, in their own text or in a comment`;
  return `${gave}. ${countWords(comments.read, 'comment')} under them ${comments.read === 1 ? 'was' : 'were'} read.`;
}

export function TrialResult({ trial: t, stale, cancelling, onCancel, language }: { trial: TrialView; stale: boolean; cancelling: boolean; onCancel: () => void; language?: string }) {
  const running = t.status === 'running';
  const missing = t.unread.reduce((n, u) => n + u.posts, 0);
  const share = trialWarning({ postsRead: t.postsRead, postsWithFindings: t.postsWithFindings, running, comments: t.comments });
  const unverified = running ? null : unverifiedWarning({ findings: t.findings.length, unverified: t.findings.filter((f) => !f.verified).length, comments: t.comments }, true);
  const warnings = [share, unverified].filter((w) => w !== null);
  // What the warning about the posts says, the sentence would say again.
  const sentence = share ? null : countSentence(t);
  return (
    <div className="space-y-3 border-t border-rule pt-4">
      <h2 className="text-[14px] font-semibold text-ink">Trial</h2>
      {stale ? <Callout tone="warn">This result belongs to an earlier question. Try again to see what the new one gives.</Callout> : null}
      {missing > 0 ? (
        <Callout tone="bad" title={`${formatNumber(missing)} of ${countWords(t.posts, 'post')} ${missing === 1 ? 'wasn’t' : 'weren’t'} read`}>
          <ul className="space-y-1">
            {t.unread.map((u) => (
              <li key={u.why} className="break-words [overflow-wrap:anywhere]">
                {t.unread.length > 1 ? `${countWords(u.posts, 'post')}: ` : ''}
                {u.why}
              </li>
            ))}
          </ul>
        </Callout>
      ) : t.status === 'failed' && t.error ? (
        <Callout tone="bad">{t.error}</Callout>
      ) : null}
      {running ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p role="status" className="text-[13px] text-ink">
            Reading: {formatNumber(t.postsRead)} of {countWords(t.posts, 'post')} read so far.
          </p>
          <Button type="button" variant="danger" size="sm" loading={cancelling} onClick={onCancel} icon={<Ban className="h-3.5 w-3.5" />}>
            Cancel
          </Button>
        </div>
      ) : sentence ? (
        <p className="text-[13.5px] text-ink">{sentence}</p>
      ) : null}
      <Warnings key={t.id} warnings={warnings} />
      {t.findings.length > 0 ? <Findings columns={t.columns} findings={t.findings} origins={t.origins} withComments={!!t.comments} language={language} /> : null}
      {t.silent.length > 0 ? (
        <div className="space-y-2">
          <h3 className="text-[13px] font-medium text-ink">{t.comments ? 'Posts without a finding, also in their comments' : 'Posts that gave no finding'}</h3>
          <p className="text-[12.5px] text-muted">If one of them should have given a finding, change the question or its columns and try again.</p>
          <ul className="divide-y divide-rule rounded-lg border border-rule bg-card">
            {t.silent.map((p) => (
              <SilentPost key={p.postId} post={p} />
            ))}
          </ul>
        </div>
      ) : null}
      <p className="text-[12.5px] text-muted">
        <a className="text-accent underline" href={`#/run/${t.runId}`}>
          Run log
        </a>
      </p>
    </div>
  );
}

/** The trial's part of the form: its button, and what the last one gave. */
export function TrialSection({
  trialId,
  cost,
  posts,
  all,
  draw,
  stale,
  language,
  start,
  onEnded,
  onGone,
}: {
  trialId: string | null;
  cost: string;
  posts: number;
  all: boolean;
  draw: string;
  stale: boolean;
  /** The language that the form asks for. */
  language?: string;
  /** Starts a trial of the form as it is now with the number given; throws why it can't. */
  start: (draw: number | null) => Promise<void>;
  /** Called with the trial's id once it no longer runs. */
  onEnded: (id: string) => void;
  onGone: () => void;
}) {
  const { trial, failed } = useTrial(trialId, onGone);
  const endedId = trial && trial.status !== 'running' ? trial.id : null;
  useEffect(() => {
    if (endedId) onEnded(endedId);
  }, [endedId]);
  // Until it is known whether the last one still reads, no other is started by a quick second click.
  const loading = trialId !== null && trial === null && failed === null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const started = useRef(false);
  const run = async (others: number | null) => {
    if (started.current) return; // A second click before the button is disabled.
    started.current = true;
    setBusy(true);
    setError(null);
    setCancelling(false);
    try {
      await start(others);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      started.current = false;
      setBusy(false);
    }
  };
  const cancel = () => {
    setCancelling(true);
    api.cancelRun(trial!.runId).catch((err: Error) => {
      setCancelling(false);
      setError(err.message);
    });
  };
  return (
    <div className="space-y-3">
      <TrialButtons
        cost={cost}
        posts={posts}
        all={all}
        trial={trial}
        draw={draw}
        busy={busy || loading || trial?.status === 'running'}
        onTry={() => void run(null)}
        onOthers={() => void run(trial!.others)}
      />
      {error ? <Callout tone="bad">{error}</Callout> : null}
      {failed ? <Callout tone="bad">The result of the trial couldn’t be loaded: {failed}</Callout> : null}
      {trial ? <TrialResult trial={trial} language={language} stale={stale} cancelling={cancelling} onCancel={cancel} /> : null}
    </div>
  );
}
