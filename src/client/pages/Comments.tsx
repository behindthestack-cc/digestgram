// The page of a comment set: what was asked for, how much was read, and the posts with their comments.

import React, { useEffect, useRef, useState } from 'react';
import { loadFailure } from '../api';
import { navigate } from '../navigation/route';
import { useFollow } from '../runs/useFollow';
import { AddQuestionCard } from '../comments/AddQuestionCard';
import { commentsApi, type HeldSet } from '../comments/api';
import { HowToRead } from '../comments/HowToRead';
import { JudgeCard } from '../comments/JudgeCard';
import { SetPost } from '../comments/SetPost';
import { FindBar } from '../comments/FindBar';
import { SetReaction } from '../comments/SetReaction';
import { useFind } from '../comments/useFind';
import { askedWords, leftWords } from '../comments/words';
import { DeleteButton } from '../deletion/DeleteButton';
import { ExportButton } from '../export/ExportButton';
import { Button, Callout, Card, Spinner, formatDateTime, formatNumber } from '../ui';
import { useIncompleteInput } from '../warnings/useIncompleteInput';
import { Warnings } from '../warnings/Warnings';
import { countWords } from '../../shared/words';
import { findIn, findPosts, findToParams, isFinding, NO_FIND, type Find } from '../../shared/commentFind';
import type { Warning } from '../../shared/warnings';
import type { CommentSetView } from '../../shared/comments';

/** How many posts are drawn at once; a set can have hundreds. */
const SHOWN = 50;

export function CommentsPage({ id }: { id: string }) {
  const [set, setSet] = useState<CommentSetView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { find, onFind } = useFind();
  const held = useRef<HeldSet | null>(null);
  const { ask } = useFollow(
    () => ({
      read: () => commentsApi.set(id, held.current),
      // Only here is it kept: an answer that is dropped leaves no trace.
      show: (r) => {
        held.current = r;
        setSet(r.set);
        setError(null);
        // A running fetch or judgement is watched.
        return r.set.status === 'being_made' || r.set.judgedBy?.status === 'running';
      },
      // Silent once a set is shown: the page says it only while it has none.
      fail: (err) => setError(loadFailure(err)),
      every: 2000,
    }),
    [id],
  );
  const gap = useIncompleteInput(set?.selectionId);
  if (error && !set) return <Callout tone="bad">{error}</Callout>;
  if (!set) return <Spinner />;
  return <CommentSetPage set={set} gap={gap} onAsked={() => void ask()} find={find} onFind={onFind} />;
}

/** How many comments the set holds, of how many its listed posts have; parts of albums have a sentence of their own. */
function SetSize({ set, listed }: { set: CommentSetView; listed: CommentSetView['posts'] }) {
  const withComments = listed.filter((p) => p.state !== 'none');
  const one = withComments.length === 1;
  const posts = countWords(withComments.length, 'post');
  const unknown = withComments.some((p) => p.total === null);
  const comments = (
    <>
      <strong>{formatNumber(set.comments)}</strong> {set.comments === 1 ? 'comment' : 'comments'}
    </>
  );
  if (listed.length === 0) return <>This set has {comments}.</>;
  if (set.exist === 0) {
    if (!unknown) return <>None of these posts has a comment.</>;
    return (
      <>
        This set has {comments}. How many {one ? 'the post has' : `the ${posts} have`} isn’t known.
      </>
    );
  }
  if (set.comments === set.exist && !unknown) {
    return (
      <>
        This set has {set.comments === 1 ? 'the' : 'all'} {comments} under {posts}.
      </>
    );
  }
  return (
    <>
      This set has {comments}. The {posts} with comments {one ? 'has' : 'have'} {unknown ? 'at least ' : ''}
      {formatNumber(set.exist)} in all.
    </>
  );
}

export function CommentSetPage({
  set,
  gap = null,
  onAsked = () => {},
  find: asked = NO_FIND,
  onFind = () => {},
}: {
  set: CommentSetView;
  /** That posts of its selection may be missing. */
  gap?: Warning | null;
  onAsked?: () => void;
  find?: Find;
  onFind?: (find: Find, typing?: boolean) => void;
}) {
  const [shown, setShown] = useState(SHOWN);
  const running = set.status === 'being_made';
  const judging = !running && set.judgedBy?.status === 'running';
  const judged = set.posts.some((p) => p.reaction.judged > 0);
  const listed = set.posts.filter((p) => p.state !== 'no_number');
  const albums = set.posts.length - listed.length;
  const leftOut = set.posts.filter((p) => p.state === 'left_out').length;
  const cut = set.posts.filter((p) => p.why === 'total_limit').length;
  const find = findIn(asked, set.questions);
  const { found, left } = findPosts(listed, find);
  const posts = find.showLeft ? [...found, ...left.map((l) => l.post)] : found;
  // A new filter starts again from its first posts.
  const address = findToParams(find).toString();
  useEffect(() => setShown(SHOWN), [address]);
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
          <SetSize set={set} listed={listed} />
          {set.comments > 0 ? ' These are the commenters under these posts, not people in general.' : ''}
        </p>
        {judged || set.questions.length > 0 ? <HowToRead set={set} /> : null}
        <div className="mt-3">
          <ExportButton of="comments" id={set.id} />
        </div>
      </header>

      <Warnings warnings={gap ? [gap] : []} selectionId={set.selectionId} />

      {set.status === 'incomplete' ? (
        <Callout tone="warn" title={set.run?.status === 'cancelled' ? 'This fetch was cancelled' : 'This fetch didn’t finish'}>
          {set.run?.error ?? 'What was read is here.'} Fetching again makes a new set.
        </Callout>
      ) : null}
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
      ) : (listed.length > 1 && set.comments > 0) || isFinding(find) ? (
        <FindBar find={find} judged={judged} questions={set.questions} onFind={onFind} />
      ) : null}
      {find.post !== null && found.length === 0 ? <p className="text-[13px] text-muted">The post of this link isn’t in this set.</p> : null}
      {isFinding(find) ? (
        <p className="text-[13px] text-muted">
          {found.length === 0 ? 'No post meets this.' : `${formatNumber(found.length)} of ${countWords(listed.length, 'post')}.`}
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

      {posts.length > 0 ? (
        <Card>
          <div className="divide-y divide-rule">
            {posts.slice(0, shown).map((p, i) => (
              <React.Fragment key={p.postId}>
                {i === found.length ? <p className="px-4 py-2 text-[12.5px] font-semibold text-muted sm:px-5">Left out: too few comments to say</p> : null}
                <SetPost setId={set.id} post={p} way={set.settings.choose} questions={set.questions} running={running} opened={find.post === p.postId} />
              </React.Fragment>
            ))}
          </div>
          {posts.length > shown ? (
            <div className="flex flex-wrap items-center gap-3 border-t border-rule px-5 py-3 text-[12.5px] text-muted">
              <Button size="sm" onClick={() => setShown(shown + SHOWN)}>
                Show more posts
              </Button>
              {formatNumber(shown)} of {formatNumber(posts.length)} shown
            </div>
          ) : null}
        </Card>
      ) : null}

      {!running && !judging ? <DeleteButton kind="comment_set" id={set.id} onDeleted={() => navigate(`selection/${set.selectionId}`)} /> : null}
    </div>
  );
}
