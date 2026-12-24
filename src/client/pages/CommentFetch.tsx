// The form for fetching the comments of a selection's posts.

import React, { useEffect, useState } from 'react';
import { loadFailure } from '../api';
import { navigate } from '../App';
import { commentsApi } from '../comments/api';
import { MarkPosts } from '../comments/MarkPosts';
import { OwnQuestions } from '../comments/OwnQuestions';
import { draftOf, firstProblem, typedQuestion, untouched } from '../comments/QuestionFields';
import { questionProblem, type QuestionDraft } from '../../shared/commentQuestions';
import { costWords } from '../comments/words';
import { countWords } from '../../shared/words';
import { Button, Callout, Card, Field, Input, Spinner, formatNumber } from '../ui';
import type { CommentCandidate, CommentChoice, JudgingCost } from '../../shared/comments';

export function CommentFetchPage({ id }: { id: string }) {
  const [loaded, setLoaded] = useState<{ posts: CommentCandidate[]; defaults: { perPost: number; total: number }; questions: QuestionDraft[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    Promise.all([commentsApi.candidates(id), commentsApi.sets(id)]).then(
      ([{ posts }, { defaults, questions }]) => setLoaded({ posts, defaults, questions }),
      (err) => setError(loadFailure(err)),
    );
  }, [id]);
  if (error) return <Callout tone="bad">{error}</Callout>;
  if (!loaded) return <Spinner />;
  return <CommentFetchForm selectionId={id} {...loaded} />;
}

export function CommentFetchForm({
  selectionId,
  posts,
  defaults,
  questions = [],
}: {
  selectionId: string;
  posts: CommentCandidate[];
  defaults: { perPost: number; total: number };
  /** What the project asked last. */
  questions?: QuestionDraft[];
}) {
  const [which, setWhich] = useState<CommentChoice['posts']>('all');
  const [most, setMost] = useState('20');
  const [marked, setMarked] = useState<Set<number>>(new Set());
  const [perPost, setPerPost] = useState(String(defaults.perPost));
  const [total, setTotal] = useState(String(defaults.total));
  const [own, setOwn] = useState(() => questions.map(typedQuestion));
  const typed = own.filter((q) => !untouched(q)).map(draftOf);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const choiceNow = (): CommentChoice => ({
    posts: which,
    ...(which === 'most' ? { most: Number(most) } : {}),
    ...(which === 'marked' ? { marked: [...marked] } : {}),
    perPost: Number(perPost),
    total: Number(total),
    questions: typed,
  });
  const [cost, setCost] = useState<JudgingCost | null>(null);
  useEffect(() => {
    let current = true;
    // After the typing has stopped; a choice that isn't complete has no figure.
    const timer = setTimeout(() => {
      // A question that isn't complete yet has no figure; the others do.
      const complete = typed.filter((q) => !questionProblem(q, 'The question'));
      commentsApi.fetchCost(selectionId, { ...choiceNow(), questions: complete }).then(
        (c) => current && setCost(c),
        () => current && setCost(null),
      );
    }, 300);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [selectionId, which, most, marked, perPost, total, own]);

  const start = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = firstProblem(own);
    setError(problem);
    if (problem) return;
    setBusy(true);
    try {
      const { commentSetId } = await commentsApi.start(selectionId, choiceNow());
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

  return (
    <form onSubmit={(e) => void start(e)} className="space-y-5">
      <header>
        <p className="text-[11.5px] font-semibold tracking-wider text-muted uppercase">
          <a className="hover:text-accent" href={`#/selection/${selectionId}`}>
            selection
          </a>{' '}
          · comments
        </p>
        <h1 className="mt-0.5 text-[22px] font-semibold tracking-tight text-ink">Fetch comments</h1>
        <p className="mt-1 text-[13px] leading-relaxed text-muted">
          Your Telegram account reads the newest comments under posts of this selection. It joins nothing and sends nothing. Names and account numbers are
          not stored: a writer is shown as a number, such as “Commenter 17”. Then Jev judges each comment with its post: does it support or oppose it, is it
          hostile or hateful, and what else you ask below.
        </p>
      </header>

      <Card>
        <fieldset className="min-w-0 space-y-3 px-5 py-4">
          <legend className="sr-only">Which posts</legend>
          <p className="text-[13px] font-medium text-ink">Which posts</p>
          {choice('all', `All ${formatNumber(posts.length)} kept posts`)}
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
        <div className="border-t border-rule px-5 py-4">
          <OwnQuestions questions={own} onChange={setOwn} />
        </div>
        <div className="grid gap-4 border-t border-rule px-5 py-4 sm:grid-cols-2">
          <Field label="At most this many comments per post" hint="The newest ones. Older ones of a longer thread are left out.">
            <Input type="number" min={1} value={perPost} onChange={(e) => setPerPost(e.target.value)} />
          </Field>
          <Field
            label="At most this many in one fetch"
            hint="Posts with the most comments are read first. The rest are listed as left out. More takes longer."
          >
            <Input type="number" min={1} value={total} onChange={(e) => setTotal(e.target.value)} />
          </Field>
        </div>
      </Card>

      {error ? <Callout tone="bad">{error}</Callout> : null}
      {cost ? <JudgingLine cost={cost} /> : null}
      <Button type="submit" variant="primary" loading={busy}>
        Fetch comments
      </Button>
    </form>
  );
}

/** What judging will cost, or why the comments are only fetched. */
export function JudgingLine({ cost }: { cost: JudgingCost }) {
  if (cost.blocked) {
    return (
      <Callout tone="warn" title="The comments are fetched, but not judged">
        {cost.blocked} You can ask Jev later, on the page of the set.
      </Callout>
    );
  }
  if (cost.comments === 0) return null;
  const judging = `Judging up to ${countWords(cost.comments, 'comment')} costs`;
  return (
    <p className="text-[13px] text-muted">
      {cost.costUsd === null
        ? `${judging} money, but how much can’t be said now; the job shows it.`
        : `${judging} ${costWords(cost.costUsd)}. It is a rough figure, because nobody knows their length yet; the job shows the real one.`}
    </p>
  );
}
