// Which posts the next question reads (#113): all of the selection, or only those a result cites.

import React from 'react';
import { countWords } from '../../shared/words';
import { formatNumber } from '../ui';
import type { QuestionAfter } from '../../shared/questionForm';

/** What "cites" means for this result, in the words of how it is stored. */
function citedWords({ kind, name, answered, only }: QuestionAfter): React.ReactNode {
  const named = (
    <>
      “<bdi>{name}</bdi>”
    </>
  );
  if (only.kind === 'repeat') return <>that the earlier question read, those {named} cites</>;
  if (kind === 'digest') return <>that the digest {named} links to or quotes</>;
  return answered ? (
    <>that the answer to {named} names findings from (verified, not excluded)</>
  ) : (
    <>that {named} has verified findings from (not excluded; it has no answer)</>
  );
}

export function WhichPosts({ after, cited, onChange }: { after: QuestionAfter; cited: boolean; onChange: (cited: boolean) => void }) {
  const option = 'flex cursor-pointer items-start gap-2 text-[13.5px] break-words text-ink [overflow-wrap:anywhere]';
  return (
    <fieldset className="space-y-1.5">
      <legend className="mb-1 text-[13px] font-medium text-ink">Which posts are read</legend>
      <label className={option}>
        <input type="radio" name="which-posts" className="mt-1" checked={!cited} onChange={() => onChange(false)} />
        <span>All {formatNumber(after.all)} posts of the selection</span>
      </label>
      <label className={option}>
        <input type="radio" name="which-posts" className="mt-1" checked={cited} onChange={() => onChange(true)} />
        <span className="min-w-0">
          Only the {countWords(after.posts, 'post')} {citedWords(after)}
        </span>
      </label>
    </fieldset>
  );
}
