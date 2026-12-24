// The form for fetching the comments of a selection's posts.

import React, { useEffect, useState } from 'react';
import { loadFailure } from '../api';
import { navigate } from '../App';
import { commentsApi } from '../comments/api';
import { MarkPosts } from '../comments/MarkPosts';
import { ChooseWay } from '../comments/ChooseWay';
import { FetchEstimate } from '../comments/FetchEstimate';
import { Button, Callout, Card, Input, Spinner, formatNumber } from '../ui';
import type { CommentCandidate, CommentChoice, CommentWay } from '../../shared/comments';

export function CommentFetchPage({ id }: { id: string }) {
  const [loaded, setLoaded] = useState<{ posts: CommentCandidate[]; defaults: { perPost: number; total: number } } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    Promise.all([commentsApi.candidates(id), commentsApi.sets(id)]).then(
      ([{ posts }, { defaults }]) => setLoaded({ posts, defaults }),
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
}: {
  selectionId: string;
  posts: CommentCandidate[];
  defaults: { perPost: number; total: number };
}) {
  const [which, setWhich] = useState<CommentChoice['posts']>('all');
  const [most, setMost] = useState('20');
  const [marked, setMarked] = useState<Set<number>>(new Set());
  const [way, setWay] = useState<CommentWay>('spread');
  const [numbers, setNumbers] = useState({ perPost: String(defaults.perPost), share: '', total: String(defaults.total) });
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
  };

  const start = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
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
          Your Telegram account reads comments under posts of this selection. It joins nothing and sends nothing. Names and account numbers are
          not stored: a writer is shown as a number, such as “Commenter 17”. Then Jev judges each comment with its post: does it support or oppose it, and is
          it hostile or hateful.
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
        <ChooseWay way={way} onWay={setWay} numbers={numbers} onNumbers={setNumbers} />
      </Card>

      {error ? <Callout tone="bad">{error}</Callout> : null}
      <FetchEstimate selectionId={selectionId} choice={settings} />
      <Button type="submit" variant="primary" loading={busy}>
        Fetch comments
      </Button>
    </form>
  );
}
