// Examples beside the numbers, loaded when asked for. They are told apart by date and link alone.

import React, { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { Callout, Spinner, cx, formatDay } from '../ui';
import { EXAMPLE_GROUPS, type CommentExamples, type ExampleGroup } from '../../shared/comments';
import { commentsApi } from './api';

const HEADINGS: Record<ExampleGroup, string> = {
  support: 'Support the post',
  oppose: 'Oppose the post',
  mixed: 'Both support and oppose it',
  hostile: 'Hostile or hateful',
};

export function ExampleGroups({ examples }: CommentExamples) {
  const groups = EXAMPLE_GROUPS.filter((g) => examples[g].length > 0);
  if (groups.length === 0) return <p className="text-[12.5px] text-muted">No comment to show as an example.</p>;
  return (
    <div className="space-y-3">
      <p className="text-[12.5px] text-muted">
        Up to three of each, chosen by a rule: the ones Jev was surest of, then those with the most reactions, never two of one account or with the same
        words, and none of only emoji or signs. They are clear cases, not typical ones.
      </p>
      {groups.map((group) => (
        <div key={group}>
          <p className="text-[12.5px] font-semibold text-ink">{HEADINGS[group]}</p>
          <ul className="divide-y divide-rule">
            {examples[group].map((e) => (
              <li key={e.url} className="py-2">
                <p dir="auto" className="text-[13.5px] break-words whitespace-pre-wrap text-ink [overflow-wrap:anywhere]">
                  {e.text}
                </p>
                <p className="mt-0.5 text-[12px] text-muted">
                  {formatDay(e.date)} ·{' '}
                  <a className="text-accent underline" href={e.url} target="_blank" rel="noreferrer">
                    on Telegram
                  </a>
                </p>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

export function Examples({ setId, postId = null }: { setId: string; postId?: number | null }) {
  const [open, setOpen] = useState(false);
  const [found, setFound] = useState<CommentExamples | null>(null);
  const [error, setError] = useState<string | null>(null);
  const toggle = () => {
    setOpen(!open);
    if (open) return;
    // Asked for again every time: more may have been judged.
    setError(null);
    commentsApi.examples(setId, postId).then(setFound, (err) => setError((err as Error).message));
  };
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={toggle} className="flex cursor-pointer items-center gap-1 text-left text-[13px] font-medium text-accent">
        <ChevronRight className={cx('h-4 w-4 transition-transform', open && 'rotate-90')} />
        Examples
      </button>
      {open ? (
        <div className="mt-2">{error ? <Callout tone="bad">{error}</Callout> : found ? <ExampleGroups examples={found.examples} /> : <Spinner />}</div>
      ) : null}
    </div>
  );
}
