// The reaction of a whole set, with its channels and examples folded away (#123).

import React from 'react';
import { ChevronRight } from 'lucide-react';
import { Card, formatNumber } from '../ui';
import { addTallies, channelsOf } from '../../shared/commentFind';
import { addReactions } from '../../shared/commentNumbers';
import { countWords } from '../../shared/words';
import type { CommentSetView } from '../../shared/comments';
import { Examples } from './Examples';
import { ReactionLine } from './ReactionLine';
import { accountsWords } from './words';

export function SetReaction({ set }: { set: CommentSetView }) {
  const whole = addReactions(set.posts.map((p) => p.reaction));
  const judged = whole.judged > 0;
  // Of one post it would say the same as the post itself.
  if (set.posts.filter((p) => p.read > 0).length < 2 || (!judged && !set.fewAccounts)) return null;
  const channels = channelsOf(set.posts).filter((c) => c.posts > 0);
  return (
    <Card>
      <div className="space-y-2.5 px-4 py-3 sm:px-5">
        {judged ? (
          <div>
            <p className="text-[12.5px] text-muted">How the commenters under these posts answered them</p>
            <ReactionLine
              reaction={whole}
              posts={set.posts.filter((p) => p.reaction.judged > 0).length}
              own={addTallies(set.posts.map((p) => p.own))}
              questions={set.questions}
            />
          </div>
        ) : null}
        {set.fewAccounts ? <p className="text-[12.5px] text-muted">{accountsWords(set.fewAccounts)}.</p> : null}
        {judged ? <Examples setId={set.id} /> : null}
        {judged && channels.length > 1 ? (
          <details className="group">
            <summary className="flex cursor-pointer list-none items-center gap-1 text-[13px] font-medium text-accent">
              <ChevronRight className="h-4 w-4 transition-transform group-open:rotate-90" />
              Compare the {formatNumber(channels.length)} channels
            </summary>
            <p className="mt-2 text-[12.5px] text-muted">
              The comments of each channel put together, so a post with many comments weighs more than a post with few.
            </p>
            <ul className="divide-y divide-rule">
              {channels.map((c) => (
                <li key={c.channelId} className="py-2">
                  <p dir="auto" className="text-[13px] break-words text-ink [overflow-wrap:anywhere]">
                    {c.channelTitle}
                  </p>
                  <ReactionLine reaction={c.reaction} posts={c.posts} own={c.own} questions={set.questions} />
                  {c.reaction.judged === 0 ? <p className="text-[12.5px] text-muted">{countWords(c.posts, 'post')}</p> : null}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </div>
    </Card>
  );
}
