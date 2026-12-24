// The box for the next question, under every digest and analysis (#113). It starts nothing: it opens
// the form of a question with what was written, where the user chooses which posts are read.

import React, { useState } from 'react';
import { Button, Card, Textarea } from '../ui';
import { MAX_QUESTION_LENGTH } from '../../shared/questions';
import type { ResultRef } from '../../shared/madeFrom';

export const askAddress = (selectionId: string, after: ResultRef, question: string): string =>
  `selection/${selectionId}/ask?${new URLSearchParams({ after: `${after.kind}:${after.id}`, q: question })}`;

export function QuestionBox({ selectionId, after }: { selectionId: string; after: ResultRef }) {
  const [question, setQuestion] = useState('');
  return (
    <Card className="p-4 sm:p-5">
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          window.location.hash = `#/${askAddress(selectionId, after, question.trim())}`;
        }}
      >
        <label className="block space-y-1">
          <span className="text-[14px] font-medium text-ink">Ask a follow-up question</span>
          <Textarea dir="auto" rows={2} value={question} maxLength={MAX_QUESTION_LENGTH} onChange={(e) => setQuestion(e.target.value)} />
        </label>
        <Button type="submit">Continue</Button>
        <p className="text-[12.5px] text-muted">Nothing is asked yet. On the next page you choose all posts, or only those this result cites.</p>
      </form>
    </Card>
  );
}
