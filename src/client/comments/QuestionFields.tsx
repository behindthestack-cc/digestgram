// One question of the user as it is typed: its words, its kind and, for a choice, its options.

import React from 'react';
import { X } from 'lucide-react';
import { Button, Field, GrowingTextarea, Input, Select } from '../ui';
import {
  MAX_QUESTION_WORDS,
  NONE_WORDS,
  questionProblem,
  tidied,
  type QuestionDraft,
  type QuestionKind,
} from '../../shared/commentQuestions';

/** A question as it is typed: the options stand one per line. `key` keeps its place in the page. */
export interface TypedQuestion {
  key: number;
  kind: QuestionKind;
  words: string;
  options: string;
}

let lastKey = 0;
export const typedQuestion = ({ kind = 'yesno', words = '', options = [] }: Partial<QuestionDraft> = {}): TypedQuestion => ({
  key: ++lastKey,
  kind,
  words,
  options: options.join('\n'),
});

export const draftOf = ({ kind, words, options }: TypedQuestion): QuestionDraft => tidied({ kind, words, options: options.split('\n') });

/** A question that has nothing typed yet gets no complaint and isn't sent with a fetch. */
export const untouched = (q: TypedQuestion) => !q.words.trim() && !q.options.trim();

/** What is wrong with the first of these questions that can't be sent, by its number in the form. */
export function firstProblem(questions: TypedQuestion[]): string | null {
  for (const [i, q] of questions.entries()) {
    const problem = untouched(q) ? null : questionProblem(draftOf(q), `Question ${i + 1}`);
    if (problem) return problem;
  }
  return null;
}

export const UNMEASURED = 'How well Jev answers your own questions hasn’t been measured. Read some comments behind a number before you rely on it.';

export const EXAMPLES = 'For example “calls for violence” or “mentions personal experience”.';

export function QuestionFields({
  value,
  label,
  onChange,
  onRemove,
}: {
  value: TypedQuestion;
  label: string;
  onChange: (value: TypedQuestion) => void;
  onRemove: () => void;
}) {
  const problem = untouched(value) ? null : questionProblem(draftOf(value), label);
  return (
    <fieldset aria-label={label} className="min-w-0 space-y-3 rounded-md border border-rule p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[12px] font-semibold tracking-wide text-muted uppercase">{label}</p>
        <Button type="button" variant="ghost" size="sm" aria-label={`Remove ${label.toLowerCase()}`} onClick={onRemove} icon={<X className="h-4 w-4" />} />
      </div>
      <Field label="What to find out about each comment">
        <Input dir="auto" value={value.words} maxLength={MAX_QUESTION_WORDS} onChange={(e) => onChange({ ...value, words: e.target.value })} />
      </Field>
      <Field label="Kind of answer">
        <Select value={value.kind} onChange={(e) => onChange({ ...value, kind: e.target.value as QuestionKind })}>
          <option value="yesno">Yes or no</option>
          <option value="choice">One of a list</option>
        </Select>
      </Field>
      {value.kind === 'choice' ? (
        <Field label="Options, one per line" hint={`“${NONE_WORDS}” is always there too.`}>
          <GrowingTextarea dir="auto" value={value.options} onChange={(e) => onChange({ ...value, options: e.target.value })} />
        </Field>
      ) : null}
      {problem ? (
        <p role="alert" className="text-[12.5px] text-bad">
          {problem}
        </p>
      ) : null}
    </fieldset>
  );
}
