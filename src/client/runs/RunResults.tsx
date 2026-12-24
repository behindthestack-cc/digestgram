// The links from a run to what it made, and what it says where that was deleted.

import React from 'react';
import type { RunResult, RunSummary } from '../../shared/types';

const listed = (words: string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);

/** What a job of each kind made; anything else of it is something it only read. */
const MADE: Record<RunSummary['kind'], RunResult[]> = { walk: ['collection', 'selection', 'digest'], selection: ['selection'], digest: ['digest'] };

export function deletedSentence({ kind, deleted = [] }: RunSummary): string | null {
  if (deleted.length === 0) return null;
  const made = deleted.filter((what) => MADE[kind].includes(what));
  const read = deleted.filter((what) => !MADE[kind].includes(what));
  const were = (words: RunResult[]) => (words.length === 1 ? 'was' : 'were');
  return [
    ...(made.length ? [`Its ${listed(made)} ${were(made)} deleted.`] : []),
    ...(read.length ? [`The ${listed(read)} it read ${were(read)} deleted.`] : []),
    'The numbers and the log of this run stay.',
  ].join(' ');
}

/** The short label in the list of runs; null when nothing the job had made was deleted. */
export function deletedLabel({ kind, deleted = [] }: RunSummary): string | null {
  const made = deleted.filter((what) => MADE[kind].includes(what));
  if (made.length === 0) return null;
  return made.every((what) => what === 'digest') ? 'digest deleted' : 'result deleted';
}

export function RunResults({ run }: { run: RunSummary }) {
  const deleted = run.deleted ?? [];
  const links: [RunResult, string | null][] = [
    ['collection', run.collectionId],
    ['selection', run.selectionId],
    ['digest', run.digestId],
  ];
  const sentence = deletedSentence(run);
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
