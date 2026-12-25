// The left-out posts a person can say of whether they matter (#167). Nothing here says how sure a
// model is of any of them. After an answer the result above is new at once; the page is scrolled by as
// much as that moved the list, so that it stays where it was.

import React, { useLayoutEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { Button, formatDay } from '../ui';
import type { ScopeCheckView } from '../../shared/scopeCheck';
import type { JudgedPost } from '../../shared/scopeJudge';
import { scopeApi } from './api';
import { PostText } from './PostText';

const ANSWERS = [
  { matters: true, words: 'Matters' },
  { matters: false, words: 'Doesn’t matter' },
] as const;

export function JudgeList({ check, onJudged, boxed }: { check: ScopeCheckView; onJudged: (check: ScopeCheckView) => void; /** In a form: the list scrolls in itself, so that it doesn't make the form longer. */ boxed?: boolean }) {
  const [said, setSaid] = useState('');
  const [failed, setFailed] = useState<string | null>(null);
  // Where the pressed button stood, to keep it there.
  const held = useRef<{ button: Element; top: number } | null>(null);
  // One answer after the other: the last answer of the server is of all of them.
  const sent = useRef<Promise<unknown>>(Promise.resolve());
  const posts = check.toJudge ?? [];
  useLayoutEffect(() => {
    const at = held.current;
    if (!at?.button.isConnected) return;
    window.scrollBy(0, at.button.getBoundingClientRect().top - at.top);
    held.current = null;
  }, [check]);
  if (posts.length === 0) return null;
  const answer = (post: JudgedPost, matters: boolean, button: Element) => {
    const to = post.matters === matters ? null : matters;
    sent.current = sent.current.then(() =>
      scopeApi.answer(check.id, post.postId, to).then(
        (r) => {
          held.current = { button, top: button.getBoundingClientRect().top };
          setFailed(null);
          setSaid(to === null ? 'The answer was taken back.' : `Saved: the post of ${post.channel} ${to ? 'matters' : 'doesn’t matter'}.`);
          onJudged(r.check);
        },
        (err: Error) => setFailed(err.message),
      ),
    );
  };
  return (
    <div className="space-y-2" data-judge>
      <ul className={boxed ? 'max-h-[28rem] space-y-2 overflow-y-auto' : 'space-y-2'}>
        {posts.map((post) => (
          <li key={post.postId} className="space-y-2 rounded-lg border border-rule bg-card p-3">
            <p className="text-[12px] text-muted">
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
            <div className="flex flex-wrap gap-2" role="group" aria-label={`Does the post of ${post.channel}, ${formatDay(post.date)}, matter?`}>
              {ANSWERS.map(({ matters, words }) => (
                <Button
                  key={words}
                  type="button"
                  size="sm"
                  variant={post.matters === matters ? 'primary' : 'secondary'}
                  aria-pressed={post.matters === matters}
                  icon={post.matters === matters ? <Check className="h-3.5 w-3.5" aria-hidden /> : undefined}
                  onClick={(e) => answer(post, matters, e.currentTarget)}
                >
                  {words}
                </Button>
              ))}
            </div>
          </li>
        ))}
      </ul>
      <p className="text-[12px] text-muted">Press the chosen answer again to take it back.</p>
      <p role="status" className="sr-only">
        {said}
      </p>
      {failed ? <p className="text-[12.5px] break-words text-bad">The answer wasn’t saved: {failed}</p> : null}
    </div>
  );
}
