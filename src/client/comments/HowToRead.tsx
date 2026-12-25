// What a reader needs once to read the numbers of a comment set: the one warning in sight, the rest folded.

import React from 'react';
import { MIN_FOR_SHARE } from '../../shared/commentNumbers';
import { SHARE_IS_A_HINT } from '../../shared/commentReliability';
import type { CommentSetView } from '../../shared/comments';
import { Fold } from './Fold';
import { UNMEASURED } from './QuestionFields';

export function HowToRead({ set }: { set: CommentSetView }) {
  const unsure = set.posts.some((p) => p.reaction.unsure > 0);
  return (
    <div className="mt-1 space-y-1.5 text-[13px] leading-relaxed text-muted">
      <p>{SHARE_IS_A_HINT} Select a number under a post to read its comments.</p>
      <Fold title="How to read these numbers">
        <ul className="mt-1 list-disc space-y-1 pl-5">
          <li>Jev judged whether each comment supports or opposes its post, or what the post reports. “Mixed” ones do both.</li>
          <li>“Take no side” are those about something else, those that only ask or inform, and those that don’t show their side.</li>
          {unsure ? <li>“Unsure” are those whose stance Jev wasn’t sure of. They often take a side, so there are probably more for and against than shown.</li> : null}
          <li>
            “Hostile” are insults, threats and contempt for a group, not sharp criticism alone: every comment that Jev finds at least{' '}
            {Math.round(set.settings.hostileFrom * 100)}% likely to be that, whatever its stance.
          </li>
          <li>Percentages are of the judged comments. Under {MIN_FOR_SHARE} of them there are only counts.</li>
          <li>These numbers count comments, not people: one person can write several, also under more than one post.</li>
          {set.reliability ? <li>{set.reliability}</li> : null}
          {set.questions.length > 0 ? <li>{UNMEASURED}</li> : null}
        </ul>
      </Fold>
    </div>
  );
}
