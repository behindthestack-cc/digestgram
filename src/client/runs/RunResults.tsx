// The links from a run to what it made, and what it says where that was deleted.

import React from 'react';
import type { RunResult, RunSummary } from '../../shared/types';

const listed = (words: string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);

export function deletedSentence(deleted: RunResult[]): string | null {
  if (deleted.length === 0) return null;
  return `Its ${listed(deleted)} ${deleted.length === 1 ? 'was' : 'were'} deleted. The numbers and the log of this run stay.`;
}

export function RunResults({ run }: { run: RunSummary }) {
  const deleted = run.deleted ?? [];
  const links: [RunResult, string | null][] = [
    ['collection', run.collectionId],
    ['selection', run.selectionId],
    ['digest', run.digestId],
  ];
  const sentence = deletedSentence(deleted);
  return (
    <div className="mt-1 space-y-1 text-[13px]">
      <p className="flex flex-wrap gap-x-4 gap-y-1">
        {links
          .filter(([what, id]) => id && !deleted.includes(what))
          .map(([what, id]) => (
            <a key={what} className="text-accent underline" href={`#/${what}/${id}`}>
              Its {what}
            </a>
          ))}
      </p>
      {sentence ? <p className="text-warn">{sentence}</p> : null}
    </div>
  );
}
