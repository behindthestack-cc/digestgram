// The page of a comment set: what was asked for, how much was read, and the posts with their comments.

import React, { useCallback, useEffect, useState } from 'react';
import { loadFailure } from '../api';
import { navigate } from '../App';
import { AddQuestionCard } from '../comments/AddQuestionCard';
import { commentsApi } from '../comments/api';
import { UNMEASURED } from '../comments/QuestionFields';
import { JudgeCard } from '../comments/JudgeCard';
import { SetPost } from '../comments/SetPost';
import { FindBar } from '../comments/FindBar';
import { SetReaction } from '../comments/SetReaction';
import { useFind } from '../comments/useFind';
import { askedWords, leftWords } from '../comments/words';
import { DeleteButton } from '../deletion/DeleteButton';
import { Button, Callout, Card, Spinner, formatDateTime, formatNumber } from '../ui';
import { countWords } from '../../shared/words';
import { findPosts, findToParams, isFinding, NO_FIND, type Find } from '../../shared/commentFind';
import type { CommentSetView } from '../../shared/comments';

/** How many posts are drawn at once; a set can have hundreds. */
const SHOWN = 50;

export function CommentsPage({ id }: { id: string }) {
  const [set, setSet] = useState<CommentSetView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { find, onFind } = useFind();
  const load = useCallback(() => {
    commentsApi.set(id).then(
      (r) => {
        setSet(r.set);
        setError(null);
      },
      (err) => setError(loadFailure(err)),
    );
  }, [id]);
  useEffect(() => load(), [load]);
  // A running fetch or judgement is watched.
  const running = set?.status === 'being_made' || set?.judgedBy?.status === 'running';
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(load, 2000);
    return () => clearInterval(timer);
  }, [running, load]);
  if (error && !set) return <Callout tone="bad">{error}</Callout>;
  if (!set) return <Spinner />;
  return <CommentSetPage set={set} onAsked={load} find={find} onFind={onFind} />;
}

export function CommentSetPage({
  set,
  onAsked = () => {},
  find = NO_FIND,
  onFind = () => {},
}: {
  set: CommentSetView;
  onAsked?: () => void;
  find?: Find;
  onFind?: (find: Find, typing?: boolean) => void;
}) {
  const [shown, setShown] = useState(SHOWN);
  const running = set.status === 'being_made';
  const judging = !running && set.judgedBy?.status === 'running';
  const judged = set.posts.some((p) => p.reaction.judged > 0);
  const unsure = set.posts.some((p) => p.reaction.unsure > 0);
  const listed = set.posts.filter((p) => p.state !== 'no_number');
  const albums = set.posts.length - listed.length;
  const leftOut = set.posts.filter((p) => p.state === 'left_out').length;
  const cut = set.posts.filter((p) => p.why === 'total_limit').length;
  const { found, left } = findPosts(listed, find);
  const posts = find.showLeft ? [...found, ...left.map((l) => l.post)] : found;
  // A new filter starts again from its first posts.
  const asked = findToParams(find).toString();
  useEffect(() => setShown(SHOWN), [asked]);
  return (
    <div className="space-y-5">
      <header>
        <p className="text-[11.5px] font-semibold tracking-wider text-muted uppercase">
          <a className="hover:text-accent" href={`#/project/${set.projectId}`}>
            project
          </a>{' '}
          ·{' '}
          <a className="hover:text-accent" href={`#/selection/${set.selectionId}`}>
            selection
          </a>{' '}
          · comments
        </p>
        <h1 className="mt-0.5 text-[22px] font-semibold tracking-tight text-ink">Comments, {formatDateTime(set.createdAt)}</h1>
        <p className="mt-1 text-[13px] text-muted">
          {askedWords(set.settings)}
          {set.extraRequests > 0 ? ` It took ${countWords(set.extraRequests, 'request')} more than planned.` : ''}
        </p>
        <p className="mt-2 text-[14px] text-ink">
          This set has <strong>{formatNumber(set.comments)}</strong> of {set.existOpen ? 'at least ' : ''}
          {countWords(set.exist, 'comment')} under {countWords(listed.filter((p) => p.state !== 'none').length, 'post')}. These are the commenters under these
          posts, not people in general.
        </p>
        {judged ? (
          <p className="mt-1 text-[13px] leading-relaxed text-muted">
            Jev judged whether each comment supports or opposes its post, or what it reports, and whether it is hostile (insults, threats, contempt for a group;
            not sharp criticism alone) with a probability from {set.settings.hostileFrom} on. Select a number to read its comments.
            {unsure ? ' The unsure ones often take a side, so there are probably more for and against than shown.' : ''}
          </p>
        ) : null}
        {judged && set.reliability ? <p className="mt-1 text-[13px] leading-relaxed text-muted">{set.reliability}</p> : null}
        {set.questions.length > 0 ? <p className="mt-1 text-[13px] leading-relaxed text-muted">{UNMEASURED}</p> : null}
      </header>

      {running ? (
        <Callout title="Still being fetched">
          The numbers grow as comments arrive.{' '}
          {set.run ? (
            <a className="text-accent underline" href={`#/run/${set.run.id}`}>
              See the job or cancel it
            </a>
          ) : null}
        </Callout>
      ) : null}
      {judging ? (
        <Callout title="Jev is judging the comments">
          <a className="text-accent underline" href={`#/run/${set.judgedBy!.id}`}>
            See the job or cancel it
          </a>
        </Callout>
      ) : null}
      {!running && !judging ? <JudgeCard set={set} onAsked={onAsked} /> : null}
      {!running && !judging ? <AddQuestionCard set={set} onAsked={onAsked} /> : null}
      {set.status === 'incomplete' ? (
        <Callout tone="warn" title={set.run?.status === 'cancelled' ? 'This fetch was cancelled' : 'This fetch didn’t finish'}>
          {set.run?.error ?? 'What was read is here.'} Fetching again makes a new set.
        </Callout>
      ) : null}
      {leftOut + cut > 0 ? (
        <Callout tone="warn" title="The limit for the whole fetch was reached">
          {leftOut > 0 ? `${countWords(leftOut, 'post was', 'posts were')} left out. ` : ''}
          {cut > 0 ? `${countWords(cut, 'post was', 'posts were')} read only partly. ` : ''}
          To get more, fetch again with a higher limit.
        </Callout>
      ) : null}
      {albums > 0 ? (
        <p className="text-[13px] text-muted">
          {countWords(albums, 'post')} {albums === 1 ? 'carries' : 'carry'} no number of comments, most likely as further parts of albums, and{' '}
          {albums === 1 ? 'was' : 'were'} not asked for any.
        </p>
      ) : null}

      <SetReaction set={set} />

      {find.post !== null ? (
        <p className="text-[13px]">
          <button type="button" className="cursor-pointer text-accent underline" onClick={() => onFind(NO_FIND)}>
            Show all posts
          </button>
        </p>
      ) : listed.length > 1 || isFinding(find) ? (
        <FindBar find={find} judged={judged} questions={set.questions} onFind={onFind} />
      ) : null}
      {isFinding(find) ? (
        <p className="text-[13px] text-muted">
          {found.length === 0 ? 'No post meets this.' : `${countWords(found.length, 'post')}.`}
          {left.length > 0 ? (
            <>
              {' '}
              {countWords(left.length, 'post is', 'posts are')} left out: {leftWords(left)}.{' '}
              <button type="button" className="cursor-pointer text-accent underline" onClick={() => onFind({ ...find, showLeft: !find.showLeft })}>
                {find.showLeft ? 'Hide them' : 'Show them after the others'}
              </button>
            </>
          ) : null}
        </p>
      ) : null}

      <Card>
        <div className="divide-y divide-rule">
          {posts.slice(0, shown).map((p) => (
            <SetPost key={p.postId} setId={set.id} post={p} way={set.settings.choose} questions={set.questions} running={running} opened={find.post === p.postId} />
          ))}
        </div>
        {posts.length > shown ? (
          <div className="border-t border-rule px-5 py-3">
            <Button size="sm" onClick={() => setShown(shown + SHOWN)}>
              Show more posts
            </Button>
          </div>
        ) : null}
      </Card>

      {!running && !judging ? <DeleteButton kind="comment_set" id={set.id} onDeleted={() => navigate(`selection/${set.selectionId}`)} /> : null}
    </div>
  );
}
