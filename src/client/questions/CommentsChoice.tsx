// Whether a question reads the comments too (#125), and of which comment set. Off unless chosen.

import React from 'react';
import { Callout, Field, Select, formatDateTime } from '../ui';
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
}: {
  selectionId: string;
  /** The finished sets of the selection, the latest first. */
  sets: FormCommentSet[];
  chosen: string | undefined;
  /** The question the form started from read a set that was deleted. */
  gone: boolean;
  /** The chosen prompt asks about comments. */
  needed: boolean;
  onChange: (set: string | undefined) => void;
}) {
  const on = sets.some((s) => s.id === chosen);
  const fetch = (
    <a className="text-accent underline" href={`#/selection/${selectionId}/comments`}>
      Fetch them
    </a>
  );
  return (
    <div className="space-y-2">
      {gone ? <Callout tone="warn">The earlier question read comments that have been deleted.</Callout> : null}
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
                    {countWords(s.comments, 'comment')} under {countWords(s.posts, 'post')}, {WAY_WORDS[s.way]} · fetched {formatDateTime(s.createdAt)}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
        </>
      )}
      {needed && !on ? (
        <Callout tone="warn">
          This prompt is about the comments. {sets.length > 0 ? 'Tick “Read the comments too”' : 'Fetch them first'}, or only the posts are read.
        </Callout>
      ) : null}
    </div>
  );
}
