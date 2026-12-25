// The left-out posts a person can say of whether they matter (#167). Nothing here says how sure a
// model is of any of them. After an answer the result above is new at once; the page is scrolled by as
// much as that moved the list, so that it stays where it was. On a phone the result is out of sight then:
// one line at the lower edge of the list says it again.

import React, { useLayoutEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { Button, formatDay } from '../ui';
import type { ScopeCheckView } from '../../shared/scopeCheck';
import type { JudgedPost } from '../../shared/scopeJudge';
import { answeredWords, unsavedWords } from '../../shared/scopeJudgeWords';
import { scopeApi } from './api';
import { PostText } from './PostText';

const ANSWERS = [
  { matters: true, words: 'Matters' },
  { matters: false, words: 'Doesn’t matter' },
] as const;

const LINE = 'rounded-lg border border-rule bg-card px-3 py-2 text-[12.5px] break-words shadow-sm';

export function JudgeList({ check, onJudged, boxed }: { check: ScopeCheckView; onJudged: (check: ScopeCheckView) => void; /** In a form: the list scrolls in itself, so that it doesn't make the form longer. */ boxed?: boolean }) {
  const [answered, setAnswered] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  // What was pressed and isn't back from the server yet, by post: working the result out can take some seconds.
  const [waiting, setWaiting] = useState<ReadonlyMap<number, boolean | null>>(new Map());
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
  const answerOf = ({ postId, matters }: JudgedPost) => (waiting.has(postId) ? waiting.get(postId)! : matters);
  const answer = (post: JudgedPost, matters: boolean, button: Element) => {
    const { postId } = post;
    const to = answerOf(post) === matters ? null : matters;
    setWaiting((w) => new Map(w).set(postId, to));
    // A later press on the same post still waits.
    const back = () => setWaiting((w) => (w.get(postId) === to ? new Map([...w].filter(([id]) => id !== postId)) : w));
    sent.current = sent.current.then(() =>
      scopeApi.answer(check.id, postId, to).then(
        (r) => {
          held.current = { button, top: button.getBoundingClientRect().top };
          setFailed(null);
          setAnswered(true);
          back();
          onJudged(r.check);
        },
        (err: Error) => {
          setFailed(unsavedWords(err));
          back();
        },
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
                  className="scroll-mb-32"
                  variant={answerOf(post) === matters ? 'primary' : 'secondary'}
                  aria-pressed={answerOf(post) === matters}
                  icon={answerOf(post) === matters ? <Check className="h-3.5 w-3.5" aria-hidden /> : undefined}
                  onClick={(e) => answer(post, matters, e.currentTarget)}
                >
                  {words}
                </Button>
              ))}
            </div>
          </li>
        ))}
      </ul>
      <p className="text-[12px] text-muted">A wrong answer now and then is allowed for; leave a post open when you are unsure. Press the chosen answer again to take it back.</p>
      {/* The buttons' scroll margin keeps one that gets the focus above this. */}
      <div role="status" className="sticky bottom-0">
        {failed ? (
          <p className={`${LINE} text-bad`}>{failed}</p>
        ) : answered ? (
          <p className={`${LINE} text-ink`}>{answeredWords(check)}</p>
        ) : null}
      </div>
    </div>
  );
}
