// Whether a question reads the comments too (#125), and of which comment set. Off unless chosen.

import React from 'react';
import { Button, Callout, Field, Select, formatDateTime, formatNumber } from '../ui';
import { countWords } from '../../shared/words';
import { WAY_WORDS } from '../../shared/analysisWords';
import type { FormCommentSet } from '../../shared/questionForm';

export function CommentsChoice({
  selectionId,
  sets,
  chosen,
  gone,
  needed,
  onChange,
  commented,
  only,
  onOnly,
  goneOnly,
}: {
  selectionId: string;
  /** The finished sets of the selection, the latest first. */
  sets: FormCommentSet[];
  chosen: string | undefined;
  /** The question the form started from read a set that was deleted, or that is of the other selection it was asked of (#149). */
  gone: boolean | 'elsewhere';
  /** The chosen prompt asks about comments. */
  needed: boolean;
  onChange: (set: string | undefined) => void;
  /** Of the posts that would be read, those with comments of the chosen set; unknown among cited posts until the estimate is there. */
  commented?: { posts: number; of: number };
  only: boolean;
  onOnly: (only: boolean) => void;
  /** The earlier question read only the posts that had those comments. */
  goneOnly?: boolean;
}) {
  const on = sets.some((s) => s.id === chosen);
  const set = sets.find((s) => s.id === chosen);
  // More than a tenth: with fewer the side is missing here and there, as it always is.
  const unjudged = set && (set.unjudged ?? 0) * 10 > (set.judgeable ?? 0) ? set.unjudged! : 0;
  const fetch = (
    <a className="text-accent underline" href={`#/selection/${selectionId}/comments`}>
      Fetch them
    </a>
  );
  return (
    <div className="space-y-2">
      {gone === 'elsewhere' ? (
        <Callout tone="warn">The earlier question also read comments{goneOnly ? ', and only the posts that had them' : ''}. They were fetched for the other selection.</Callout>
      ) : null}
      {gone === true ? <Callout tone="warn">The earlier question read comments that have been deleted{goneOnly ? ', and only the posts that had them' : ''}.</Callout> : null}
      {sets.length === 0 ? (
        <p className="text-[12.5px] text-muted">No comments have been fetched for this selection. {fetch} to ask about them too.</p>
      ) : (
        <>
          <label className="flex cursor-pointer items-center gap-2 text-[13px] font-medium text-ink">
            <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked ? sets[0]!.id : undefined)} />
            Read the comments too
          </label>
          <p className="text-[12.5px] text-muted">The comments’ texts are sent to the reader’s model.</p>
          {on ? (
            <Field label="Which comments">
              <Select value={chosen} onChange={(e) => onChange(e.target.value)}>
                {sets.map((s) => (
                  <option key={s.id} value={s.id}>
                    {formatDateTime(s.createdAt)} · {countWords(s.comments, 'comment')} under {countWords(s.posts, 'post')}, {WAY_WORDS[s.way]}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          {on && commented && commented.posts < commented.of ? (
            <>
              <label className="flex cursor-pointer items-start gap-2 text-[13px] text-ink">
                <input type="checkbox" className="mt-1" checked={only} onChange={(e) => onOnly(e.target.checked)} />
                <span>
                  Only the posts with these comments ({formatNumber(commented.posts)} of {formatNumber(commented.of)})
                </span>
              </label>
              {only && commented.posts === 0 ? <Callout tone="warn">None of these posts has comments in this set, so nothing would be read.</Callout> : null}
            </>
          ) : null}
          {unjudged ? (
            <Callout tone="warn">
              Jev hasn’t judged whether {formatNumber(unjudged)} of {countWords(set!.judgeable!, 'comment')} are for or against their posts, so that will
              be missing.{' '}
              <a className="underline" href={`#/comments/${set!.id}`}>
                Ask Jev on the page of this set
              </a>
              .
            </Callout>
          ) : null}
        </>
      )}
      {needed && !on ? (
        <Callout tone="warn">
          <p>This prompt is about the comments. {sets.length > 0 ? 'Without them, only the posts are read.' : 'Fetch them first, or only the posts are read.'}</p>
          {sets.length > 0 ? (
            <Button type="button" size="sm" className="mt-2" onClick={() => onChange(sets[0]!.id)}>
              Read them too
            </Button>
          ) : null}
        </Callout>
      ) : null}
    </div>
  );
}
