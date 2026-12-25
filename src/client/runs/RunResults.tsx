// The links from a run to what it made, and what it says where that was deleted.

import React from 'react';
import type { RunResult, RunSummary } from '../../shared/types';

const WORDS: Record<RunResult, string> = { collection: 'collection', selection: 'selection', walk_selection: 'walk topic’s selection', digest: 'digest', analysis: 'question', comment_set: 'comment set' };

const listed = (results: RunResult[]) => {
  const words = results.map((what) => WORDS[what]);
  return words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
};

/** What a job of each kind made; anything else of it is something it only read. */
const MADE: Record<RunSummary['kind'], RunResult[]> = { walk: ['collection', 'selection', 'walk_selection', 'digest'], selection: ['selection'], digest: ['digest'], question: ['analysis'], trial: [], comments: ['comment_set'], scope_check: [], merge: ['collection'], combine: ['selection'] };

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

/** The label in the list of runs, which names what was deleted; null when nothing the job had made was. */
export function deletedLabel({ kind, deleted = [] }: RunSummary): string | null {
  const made = deleted.filter((what) => MADE[kind].includes(what));
  return made.length === 0 ? null : `${listed(made)} deleted`;
}

export function RunResults({ run }: { run: RunSummary }) {
  const deleted = run.deleted ?? [];
  const links: [RunResult, string | null][] = [
    ['collection', run.collectionId],
    ['selection', run.selectionId],
    ['digest', run.digestId],
    ['comment_set', run.commentSetId ?? null],
  ];
  const sentence = deletedSentence(run);
  return (
    <div className="mt-1 space-y-1 text-[13px]">
      <p className="flex flex-wrap gap-x-4 gap-y-1">
        {links
          .filter(([what, id]) => id && !deleted.includes(what))
          .map(([what, id]) => (
            <a key={what} className="text-accent underline" href={`#/${what === 'comment_set' ? 'comments' : what}/${id}`}>
              Its {what === 'comment_set' ? 'comments' : what}
            </a>
          ))}
      </p>
      {sentence ? <p className="text-warn">{sentence}</p> : null}
    </div>
  );
}
