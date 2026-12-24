// The user's own questions in the form for a fetch: one line until there is one.

import React from 'react';
import { Plus } from 'lucide-react';
import { Button } from '../ui';
import { MAX_QUESTIONS } from '../../shared/commentQuestions';
import { EXAMPLES, QuestionFields, typedQuestion, UNMEASURED, type TypedQuestion } from './QuestionFields';

export function OwnQuestions({ questions, onChange }: { questions: TypedQuestion[]; onChange: (questions: TypedQuestion[]) => void }) {
  const add = () => onChange([...questions, typedQuestion()]);
  if (questions.length === 0) {
    return (
      <div className="space-y-1">
        <Button type="button" size="sm" onClick={add} icon={<Plus className="h-3.5 w-3.5" />}>
          Add a question of your own
        </Button>
        <p className="text-[12.5px] text-muted">{EXAMPLES}</p>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <p className="text-[13px] font-medium text-ink">Your questions</p>
      <p className="text-[12.5px] leading-relaxed text-muted">{UNMEASURED} Read some comments behind a number before you rely on it.</p>
      {questions.map((q, i) => (
        <QuestionFields
          key={q.key}
          label={`Question ${i + 1}`}
          value={q}
          onChange={(value) => onChange(questions.map((other) => (other.key === q.key ? value : other)))}
          onRemove={() => onChange(questions.filter((other) => other.key !== q.key))}
        />
      ))}
      <div className="flex flex-wrap gap-2">
        {questions.length < MAX_QUESTIONS ? (
          <Button type="button" size="sm" onClick={add} icon={<Plus className="h-3.5 w-3.5" />}>
            Add another question
          </Button>
        ) : null}
        <Button type="button" size="sm" variant="ghost" onClick={() => onChange([])}>
          Remove all
        </Button>
      </div>
    </div>
  );
}
