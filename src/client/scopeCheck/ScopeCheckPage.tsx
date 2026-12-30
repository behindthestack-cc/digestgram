// The page of a scope check, for a beginner from the top: the result and what to do, the left-out posts to
// read, the search words, how it was worked out, and every post that was asked.

import { OriginSamplesNote } from './OriginSamplesNote';
import React, { useEffect, useState } from 'react';
import { api, loadFailure } from '../api';
import { Button, Callout, Card, CardHeader, formatDay, formatDateTime, formatNumber, GrowingTextarea, Select, Spinner } from '../ui';
import { countWords } from '../../shared/words';
import { ABOUT_ALL_POSTS, exampleHeading, knownLeads, notSampledWords, numbersSentence, rangeMeans, rareSentence, readingSentence, resultSentence, shownExamples, SMALLER_WORDS, wideSentence, WONT_SETTLE_WORDS } from '../../shared/scopeCheckWords';
import { MATCHES_FROM, SCOPE_PAGE_SIZE, type GroupView, type ScopeAskedPost, type ScopeCheckView, type ScopeGroup, type ScopePostPage } from '../../shared/scopeCheck';
import { useFollow } from '../runs/useFollow';
import { NotLoaded } from '../runs/NotLoaded';
import { scopeApi } from './api';
import { costWords, runningWords, wantsAgain } from './words';
import { Examples } from './Examples';
import { JudgeList } from './JudgeList';
import { PostText } from './PostText';
import { judgeWords, youWords } from '../../shared/scopeJudgeWords';
import { SearchWords } from './SearchWords';
import { WayOut } from './WayOut';
import { priceWords } from '../../shared/subscription';

const POLL_MS = 1000;
/** Where `#/scope-check/<id>?posts` leads. */
const POSTS_ID = 'left-out-posts';

function Group({ name, group, seen, read, judged }: { name: string; group: GroupView; seen: boolean; read: boolean; judged?: boolean }) {
  const range = `between ${formatNumber(group.low)} and ${formatNumber(group.high)}`;
  // Where the search knows of more than the sample gives, the sample's own number would mislead.
  const about =
    group.low === group.high ? formatNumber(group.low) : knownLeads(group) ? range : `${group.point === null ? '—' : formatNumber(Math.round(group.point))} (${range})`;
  return (
    <div className="min-w-0">
      <h3 className="text-[13px] font-medium text-ink">{name}</h3>
      <p className="text-[12.5px] text-muted">
        {countWords(group.posts, 'post')}; {group.asked === group.posts ? 'all were asked' : `${formatNumber(group.asked)} of them were asked`}
        {group.answered < group.asked ? `, ${formatNumber(group.answered)} got an answer` : ''}
        {group.refused > 0 ? `, ${formatNumber(group.refused)} Jev refused` : ''}.
      </p>
      {seen && group.posts > 0 ? (
        <p className="mt-1 text-[13.5px] text-ink">
          {/* Where every post was asked and the estimate is the count, it is said once. */}
          {group.asked === group.posts && Math.round(group.point ?? -1) === group.matching ? null : `${judged ? 'With your answers,' : read ? 'The models say' : 'Jev says'} ${formatNumber(group.matching)} of them match. `}Posts that matter: {about}.
        </p>
      ) : null}
    </div>
  );
}

function Post({ post }: { post: ScopeAskedPost }) {
  return (
    <li className="space-y-1 p-3">
      <p className="text-[12px] text-muted">
        <span className="font-medium text-ink">{post.probability === null ? 'No answer' : `${Math.round(post.probability * 100)}% yes`}</span>
        {' · '}
        {post.group === 'selected' ? 'selected' : 'left out'}
        {post.reader === null ? null : (
          <>
            {' · '}
            <span className="font-medium text-ink">second model: {post.reader ? 'matches' : 'doesn’t match'}</span>
          </>
        )}
        {post.judged === null ? null : (
          <>
            {' · '}
            <span className="font-medium text-ink">you: {post.judged ? 'matters' : 'doesn’t matter'}</span>
          </>
        )}
        {' · '}
        <bdi>{post.channel}</bdi> · {formatDay(post.date)}
        {post.url ? (
          <>
            {' · '}
            <a className="text-accent underline" href={post.url} target="_blank" rel="noreferrer">
              Open post
            </a>
          </>
        ) : null}
      </p>
      <PostText text={post.text} />
    </li>
  );
}

function AskedPosts({ check }: { check: ScopeCheckView }) {
  const [group, setGroup] = useState<ScopeGroup | ''>('');
  const [match, setMatch] = useState<'yes' | 'no' | 'none' | 'differ' | ''>('');
  const read = (check.reading?.read ?? 0) > 0;
  const answers = check.toJudge?.map((p) => p.matters).join();
  const [page, setPage] = useState(1);
  const [found, setFound] = useState<ScopePostPage | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    let over = false;
    scopeApi.posts(check.id, { group: group || undefined, match: match || undefined, page }).then(
      (r) => !over && (setFound(r), setFailed(null)),
      (err: Error) => !over && setFailed(err.message),
    );
    return () => {
      over = true;
    };
  }, [check.id, check.status, check.answered, answers, group, match, page]);
  const pages = found ? Math.max(1, Math.ceil(found.total / SCOPE_PAGE_SIZE)) : 1;
  return (
    <Card>
      <CardHeader title="The posts that were asked" subtitle={`The most probable first. A post counts as matching ${read ? 'when the second model says so, and where it didn’t read it ' : ''}from ${MATCHES_FROM * 100}% yes${read ? ' by Jev' : ''}.${check.measurement.judged ? ' Where you answered, your answer counts.' : ''}`} />
      <div className="space-y-3 p-4">
        <div className="flex flex-col gap-2 sm:flex-row">
          <Select aria-label="Which posts" value={group} onChange={(e) => (setGroup(e.target.value as ScopeGroup | ''), setPage(1))}>
            <option value="">Selected and left out</option>
            <option value="selected">Selected posts</option>
            <option value="left_out">Left-out posts</option>
          </Select>
          <Select aria-label="Which answer" value={match} onChange={(e) => (setMatch(e.target.value as typeof match), setPage(1))}>
            <option value="">Every answer</option>
            <option value="yes">Matching</option>
            <option value="no">Not matching</option>
            <option value="none">No answer</option>
            {read ? <option value="differ">The two models disagree</option> : null}
          </Select>
        </div>
        {failed ? <Callout tone="bad">The posts couldn’t be loaded: {failed}</Callout> : null}
        {found ? (
          <>
            <p className="text-[12.5px] text-muted">{countWords(found.total, 'post')}</p>
            {found.posts.length > 0 ? (
              <ul className="divide-y divide-rule rounded-lg border border-rule bg-card">
                {found.posts.map((p) => (
                  <Post key={p.postId} post={p} />
                ))}
              </ul>
            ) : null}
            {pages > 1 ? (
              <div className="flex items-center justify-between gap-3">
                <Button size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                  Previous
                </Button>
                <span className="text-[12.5px] text-muted">
                  Page {page} of {pages}
                </span>
                <Button size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>
                  Next
                </Button>
              </div>
            ) : null}
          </>
        ) : (
          <Spinner />
        )}
      </div>
    </Card>
  );
}

export function ScopeCheckDetails({
  check,
  busy,
  error,
  onStart,
  onCancel,
  cancelling,
  onJudged = () => {},
  posts = true,
}: {
  onJudged?: (check: ScopeCheckView) => void;
  check: ScopeCheckView;
  busy: boolean;
  error: string | null;
  onStart: (body: { postQuestion?: string; selected?: number; leftOut?: number; words?: string[]; commonToo?: string[] }) => void;
  onCancel: () => void;
  cancelling: boolean;
  /** The list of posts loads them itself; false leaves it out. */
  posts?: boolean;
}) {
  const [own, setOwn] = useState(check.postQuestion);
  const m = check.measurement;
  const running = check.status === 'running';
  const done = check.status === 'done';
  const numbers = done ? numbersSentence(m) : null;
  const wide = done ? wideSentence(m) : null;
  const range = done ? rangeMeans(m) : null;
  const rare = done ? rareSentence(m) : null;
  const reading = done ? readingSentence(check.reading, m.state) : null;
  // Why nothing was read stands with the result; what was read is part of how it was worked out.
  const readAny = (check.reading?.read ?? 0) > 0 && m.state === 'measured';
  const examples = shownExamples(m, check.examples);
  const heading = exampleHeading(examples, m);
  const toJudge = done ? judgeWords(check) : null;
  const you = done ? youWords(m) : null;
  const larger = check.larger;
  const ofCriteria = check.about === 'criteria';
  // This check's own words: another tab may have searched others since.
  const { words = [], commonToo } = check.search ?? {};
  const sameWords = words.length > 0 ? { words: words.map((w) => w.word), commonToo } : {};
  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <p className="text-[11.5px] font-semibold tracking-wider text-muted uppercase">
          <a className="hover:text-accent" href={`#/selection/${check.selectionId}`}>
            Selection
          </a>{' '}
          · scope check
        </p>
        <h1 className="text-[22px] font-semibold tracking-tight break-words text-ink">
          {ofCriteria ? 'Did the filter keep what its criteria ask for?' : 'Does this question fit the selection?'}
        </h1>
        <p dir="auto" className="text-[13.5px] break-words text-ink">
          {ofCriteria ? check.postQuestion : check.question}
        </p>
        {ofCriteria ? (
          <p className="text-[12.5px] text-muted">The check of a digest: the criteria this selection was made by.</p>
        ) : (
          <p className="text-[13px]">
            <a className="text-accent underline" href={`#/selection/${check.selectionId}/ask`}>
              Back to the question
            </a>
          </p>
        )}
      </header>

      <Card>
        <div className="space-y-2 p-5 break-words">
          {running ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p role="status" className="text-[13.5px] text-ink">
                {runningWords(check)}
              </p>
              <Button variant="danger" size="sm" loading={cancelling} onClick={onCancel}>
                Cancel
              </Button>
            </div>
          ) : done ? (
            <p className="text-[16px] font-semibold text-ink">{resultSentence(m, check.about)}</p>
          ) : (
            <Callout tone="bad">{check.status === 'cancelled' ? 'The check was cancelled.' : (check.error ?? 'The check failed.')}</Callout>
          )}
          {you ? <p className="text-[13.5px] text-ink">{you}</p> : null}
          {numbers ? <p className="text-[13.5px] text-ink">{numbers}</p> : null}
          {rare ? <p className="text-[13.5px] text-ink">{rare}</p> : null}
          {reading && !readAny ? <p className="text-[13px] text-ink">{reading}</p> : null}
          {check.moreWontSettle ? <p className="text-[13px] text-ink">{WONT_SETTLE_WORDS}</p> : null}
          {larger ? (
            <div className="space-y-1">
              <p className="text-[13px] text-ink">
                {larger.all
                  ? 'Only asking every left-out post would tell which it is.'
                  : 'A larger sample would probably tell which it is.'}
              </p>
              <Button
                variant="primary"
                className="max-w-full text-left whitespace-normal!"
                loading={busy}
                onClick={() => onStart({ postQuestion: check.postQuestion, selected: larger.selected, leftOut: larger.leftOut, ...sameWords })}
              >
                Ask {formatNumber(larger.selected)} selected and {formatNumber(larger.leftOut)} left-out posts · {costWords(larger)}
              </Button>
              {larger.readsUpTo ? <p className="text-[12.5px] text-muted">The second model reads at most {formatNumber(larger.readsUpTo)} posts.</p> : null}
            </div>
          ) : null}
          {!ofCriteria && wantsAgain(check) ? (
            <Button variant={larger ? 'secondary' : 'primary'} loading={busy} onClick={() => onStart({ postQuestion: check.postQuestion, ...sameWords })}>
              Check again
            </Button>
          ) : null}
          {done ? <WayOut checkId={check.id} answers={check.toJudge?.map((p) => p.matters).join()} /> : null}
          {error ? <Callout tone="bad">{error}</Callout> : null}
        </div>
      </Card>

      {toJudge ? (
        <div id={POSTS_ID} className="scroll-mt-16">
          <Card>
            <CardHeader title={toJudge} subtitle="From the random sample and from the search, in no order of how likely they are." />
            <div className="p-5">
              <JudgeList check={check} onJudged={onJudged} />
            </div>
          </Card>
        </div>
      ) : examples.length > 0 ? (
        <div id={POSTS_ID} className="scroll-mt-16">
          <Card>
            <CardHeader title={heading.title} subtitle={`${ofCriteria ? 'The best of them.' : 'The best of the sample and of the search.'}${heading.note ? ` ${heading.note}` : ''}`} />
            <div className="p-5">
              <Examples examples={examples} />
            </div>
          </Card>
        </div>
      ) : null}

      {ofCriteria ? null : (
        <SearchWords key={`${check.id}:${check.search ? 'searched' : ''}`} check={check} busy={busy} onStart={(body) => onStart({ postQuestion: check.postQuestion, ...body })} />
      )}

      <Card>
        <CardHeader title="How this was worked out" />
        <div className="space-y-4 p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Group name="Selected posts" group={m.selected} seen={done && m.state === 'measured'} read={(m.read ?? 0) > 0} />
            <Group name="Left-out posts" group={m.leftOut} seen={done && m.state === 'measured'} read={(m.read ?? 0) > 0} judged={(m.judged ?? 0) > 0} />
          </div>
          <OriginSamplesNote origins={check.origins} />
          <p className="text-[12.5px] text-muted">{notSampledWords(check)}</p>
          {done ? <p className="text-[12.5px] text-muted">{ABOUT_ALL_POSTS}</p> : null}
          {check.smaller ? <p className="text-[12.5px] text-muted">{SMALLER_WORDS}</p> : null}
          {wide ? <p className="text-[12.5px] text-muted">{wide}</p> : null}
          {range ? <p className="text-[12.5px] text-muted">{range}</p> : null}
          {reading && readAny ? <p className="text-[12.5px] text-muted">{reading}</p> : null}
          {ofCriteria ? (
            <p className="text-[12.5px] break-words text-muted">Jev judged each post by the criteria above when the selection was made. It wasn’t asked again.</p>
          ) : (
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              onStart({ postQuestion: own });
            }}
          >
            <label className="block text-[13px] font-medium text-ink">
              The question each post was asked
              <GrowingTextarea dir="auto" className="mt-1 font-normal" value={own} onChange={(e) => setOwn(e.target.value)} />
            </label>
            <p className="text-[12.5px] text-muted">
              {check.ownQuestion ? 'You changed this sentence.' : 'Made from your question and columns.'} A post counts when it holds something
              that belongs in the answer.
            </p>
            {own.trim() !== check.postQuestion ? (
              <Button type="submit" loading={busy}>
                Check again with this question
              </Button>
            ) : null}
          </form>
          )}
          <p className="text-[12.5px] break-words text-muted">
            Seed {check.seed} · {check.model} · {priceWords(check.costUsd, check.subscriptionTokens)} · {formatDateTime(check.createdAt)} ·{' '}
            <a className="text-accent underline" href={`#/run/${check.runId}`}>
              Run log
            </a>
          </p>
        </div>
      </Card>

      {posts ? <AskedPosts check={check} /> : null}
    </div>
  );
}

export function ScopeCheckPage({ id }: { id: string }) {
  const [check, setCheck] = useState<ScopeCheckView | null>(null);
  const [failed, setFailed] = useState<Error | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const { ask, put } = useFollow(
    () => ({
      read: () => scopeApi.check(id).then((r) => r.check),
      show: (c) => {
        setCheck(c);
        setFailed(null);
        return c.status === 'running';
      },
      fail: setFailed,
      every: POLL_MS,
    }),
    [id],
  );
  const shown = check !== null;
  useEffect(() => {
    if (shown && window.location.hash.endsWith('?posts')) document.getElementById(POSTS_ID)?.scrollIntoView();
  }, [shown, id]);
  if (!check) return failed ? <NotLoaded failure={failed} /> : <Spinner />;
  return (
    <ScopeCheckDetails
      check={check}
      busy={busy}
      error={error ?? (failed ? loadFailure(failed) : null)}
      cancelling={cancelling}
      onJudged={put}
      onCancel={() => {
        setCancelling(true);
        api.cancelRun(check.runId).then(() => ask(), (err: Error) => (setError(err.message), setCancelling(false)));
      }}
      onStart={(body) => {
        setBusy(true);
        setError(null);
        scopeApi.start(check.selectionId, { question: check.question, columns: check.columns, ...body }).then(
          (r) => {
            setBusy(false);
            window.location.hash = `#/scope-check/${r.checkId}`;
          },
          (err: Error) => (setBusy(false), setError(err.message)),
        );
      }}
    />
  );
}
