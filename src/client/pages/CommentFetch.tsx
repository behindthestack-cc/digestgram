// The form for fetching the comments of a selection's posts.

import React, { useEffect, useState } from 'react';
import { api, loadFailure } from '../api';
import { AskAgain } from '../selection/AskAgain';
import { navigate } from '../navigation/route';
import { commentsApi } from '../comments/api';
import { MarkPosts } from '../comments/MarkPosts';
import { ChooseWay } from '../comments/ChooseWay';
import { FetchEstimate } from '../comments/FetchEstimate';
import { OwnQuestions } from '../comments/OwnQuestions';
import { draftOf, notReady, typedQuestion, untouched } from '../comments/QuestionFields';
import { questionProblem, type QuestionDraft } from '../../shared/commentQuestions';
import { Button, Callout, Card, Input, Spinner, formatNumber } from '../ui';
import { countWords } from '../../shared/words';
import type { PartState } from '../../shared/collections';
import type { CommentCandidate, CommentChoice, CommentWay } from '../../shared/comments';

export function CommentFetchPage({ id }: { id: string }) {
  const [loaded, setLoaded] = useState<{ posts: CommentCandidate[]; defaults: { perPost: number; total: number }; questions: QuestionDraft[]; selection: SelectionState } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    Promise.all([commentsApi.candidates(id), commentsApi.sets(id), api.selection(id)]).then(
      ([{ posts }, { defaults, questions }, { selection }]) =>
        setLoaded({ posts, defaults, questions, selection: { status: selection.status, withoutAnswer: selection.stages.withoutAnswer } }),
      (err) => setError(loadFailure(err)),
    );
  }, [id]);
  if (error) return <Callout tone="bad">{error}</Callout>;
  if (!loaded) return <Spinner />;
  return <CommentFetchForm selectionId={id} {...loaded} />;
}

/** What of the selection decides whether, and with what warning, its comments can be fetched. */
export interface SelectionState {
  status: PartState;
  withoutAnswer: number;
}

export function CommentFetchForm({
  selectionId,
  posts,
  defaults,
  questions = [],
  selection,
}: {
  selectionId: string;
  posts: CommentCandidate[];
  defaults: { perPost: number; total: number };
  /** What the project asked last. */
  questions?: QuestionDraft[];
  selection?: SelectionState;
}) {
  const [which, setWhich] = useState<CommentChoice['posts']>('all');
  const [most, setMost] = useState('20');
  const [marked, setMarked] = useState<Set<number>>(new Set());
  const [way, setWay] = useState<CommentWay>('spread');
  const [numbers, setNumbers] = useState({ perPost: String(defaults.perPost), share: '', total: String(defaults.total) });
  const [own, setOwn] = useState(() => questions.map(typedQuestion));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const settings: CommentChoice = {
    choose: way,
    share: numbers.share === '' ? null : Number(numbers.share),
    posts: which,
    ...(which === 'most' ? { most: Number(most) } : {}),
    ...(which === 'marked' ? { marked: [...marked] } : {}),
    perPost: Number(numbers.perPost),
    total: Number(numbers.total),
    questions: own.filter((q) => !untouched(q)).map(draftOf),
  };

  const start = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = notReady(own);
    setError(problem);
    if (problem) return;
    setBusy(true);
    try {
      const { commentSetId } = await commentsApi.start(selectionId, settings);
      navigate(`comments/${commentSetId}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  const choice = (value: CommentChoice['posts'], label: React.ReactNode) => (
    <label className="flex cursor-pointer items-start gap-2 text-[13.5px] text-ink">
      <input type="radio" name="which" className="mt-1" checked={which === value} onChange={() => setWhich(value)} />
      <span>{label}</span>
    </label>
  );

  const beingMade = selection?.status === 'being_made';
  const missing = selection?.withoutAnswer ?? 0;
  const formShown = !beingMade && posts.length > 0;
  const head = (
    <header>
      <p className="text-[11.5px] font-semibold tracking-wider text-muted uppercase">
        <a className="hover:text-accent" href={`#/selection/${selectionId}`}>
          selection
        </a>{' '}
        · comments
      </p>
      <h1 className="mt-0.5 text-[22px] font-semibold tracking-tight text-ink">Fetch comments</h1>
      <p className="mt-1 text-[13px] leading-relaxed text-muted">
        Your Telegram account reads comments under posts of this selection. It joins nothing and sends nothing. Names and account numbers are
        not stored: a writer is shown as a number, such as “Commenter 17”. Then Jev judges each comment with its post: does it support or oppose it, is it
        hostile or hateful{formShown ? ', and what else you ask below' : ''}.
      </p>
    </header>
  );
  if (!formShown) {
    return (
      <div className="space-y-5">
        {head}
        {beingMade ? (
          <Callout tone="accent">This selection is still being made. Fetch its comments when that is done.</Callout>
        ) : (
          <NoKeptPost selectionId={selectionId} missing={missing} />
        )}
      </div>
    );
  }

  return (
    <form onSubmit={(e) => void start(e)} className="space-y-5">
      {head}

      <Card>
        <fieldset className="min-w-0 space-y-3 px-5 py-4">
          <legend className="sr-only">Which posts</legend>
          <p className="text-[13px] font-medium text-ink">Which posts</p>
          {choice('all', posts.length === 1 ? 'The 1 kept post' : `All ${formatNumber(posts.length)} kept posts`)}
          {missing > 0 ? (
            <p className="pl-5 text-[12.5px] leading-relaxed text-muted">
              {countWords(missing, 'post has', 'posts have')} no answer from Jev and so {missing === 1 ? 'isn’t' : 'aren’t'} among these.{' '}
              <AskAgain selectionId={selectionId} /> makes a new selection, which starts without the comments fetched for this one: if you want{' '}
              {missing === 1 ? 'that post' : 'those posts'}, ask again first.
            </p>
          ) : null}
          {choice(
            'most',
            <span className="flex flex-wrap items-center gap-2">
              The posts with the most comments:
              <Input
                aria-label="How many posts"
                type="number"
                min={1}
                className="!w-24"
                value={most}
                onFocus={() => setWhich('most')}
                onChange={(e) => setMost(e.target.value)}
              />
            </span>,
          )}
          {choice('marked', 'Posts I mark')}
          {which === 'marked' ? <MarkPosts posts={posts} marked={marked} onChange={setMarked} /> : null}
        </fieldset>
        <ChooseWay way={way} onWay={setWay} numbers={numbers} onNumbers={setNumbers} />
        <div className="border-t border-rule px-5 py-4">
          <OwnQuestions questions={own} onChange={setOwn} />
        </div>
      </Card>

      {error ? <Callout tone="bad">{error}</Callout> : null}
      {/* A question that isn't complete yet has no cost; the others do. */}
      <FetchEstimate selectionId={selectionId} choice={{ ...settings, questions: settings.questions!.filter((q) => !questionProblem(q, 'The question')) }} />
      <Button type="submit" variant="primary" loading={busy}>
        Fetch comments
      </Button>
    </form>
  );
}

/** In the place of the form: a fetch without a kept post would be refused. */
function NoKeptPost({ selectionId, missing }: { selectionId: string; missing: number }) {
  return (
    <Callout tone="warn">
      This selection kept no posts, so there are no comments to fetch.{' '}
      {missing > 0 ? (
        <>
          {countWords(missing, 'post has', 'posts have')} no answer from Jev: <AskAgain selectionId={selectionId} />.
        </>
      ) : (
        <>
          <a className="text-accent underline" href={`#/selection/${selectionId}/new`}>
            Make a new selection
          </a>{' '}
          with lower thresholds or other criteria.
        </>
      )}
    </Callout>
  );
}
