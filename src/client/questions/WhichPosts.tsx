// Which posts the next question reads (#113): all of the selection, or only those a result cites.

import React from 'react';
import { countWords } from '../../shared/words';
import { ResultName } from '../madeFrom/ResultName';
import type { QuestionAfter } from '../../shared/questionForm';

/** The cited posts, in the words of how the result cites them. */
function citedPosts({ kind, name, answered, only, posts }: QuestionAfter): React.ReactNode {
  const n = countWords(posts, 'post');
  const named = <ResultName name={name} ofDigest={kind === 'digest'} />;
  if (only.kind === 'repeat') return <>Only the {n} that the earlier question was asked of, cited by {named}</>;
  if (kind === 'digest') return <>Only the {n} that the digest {named} links to or quotes</>;
  return answered ? (
    <>Only the {n} that the answer to {named} rests on</>
  ) : (
    <>Only the {n} with findings of {named}, which has no answer</>
  );
}

export function WhichPosts({ after, cited, onChange }: { after: QuestionAfter; cited: boolean; onChange: (cited: boolean) => void }) {
  if (after.posts === 0) {
    return (
      <p className="text-[13.5px] break-words text-ink [overflow-wrap:anywhere]">
        <ResultName name={after.name} ofDigest={after.kind === 'digest'} /> cites none of the posts, so all of them are read.
      </p>
    );
  }
  const option = 'flex cursor-pointer items-start gap-2 text-[13.5px] break-words text-ink [overflow-wrap:anywhere]';
  return (
    <fieldset className="space-y-1.5">
      <legend className="mb-1 text-[13px] font-medium text-ink">Which posts are read</legend>
      <label className={option}>
        <input type="radio" name="which-posts" className="mt-1" checked={!cited} onChange={() => onChange(false)} />
        <span>All {countWords(after.all, 'post')} of the selection</span>
      </label>
      <label className={option}>
        <input type="radio" name="which-posts" className="mt-1" checked={cited} onChange={() => onChange(true)} />
        <span className="min-w-0">
          {citedPosts(after)}
          <span className="block text-[12.5px] text-muted">
            Quicker and cheaper, but the answer then says nothing about the other posts.
            {after.only.kind === 'analysis' ? ' Unverified and excluded findings don’t count.' : ''}
          </span>
        </span>
      </label>
    </fieldset>
  );
}
