// Adding a question to a finished set, with what asking it costs before it is asked.

import React, { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { Button, Card } from '../ui';
import { countWords } from '../../shared/words';
import { MAX_QUESTIONS, questionProblem } from '../../shared/commentQuestions';
import type { CommentSetView, JudgingCost } from '../../shared/comments';
import { commentsApi } from './api';
import { draftOf, EXAMPLES, QuestionFields, typedQuestion, UNMEASURED, untouched, type TypedQuestion } from './QuestionFields';
import { costWords } from './words';

export function AddQuestionCard({ set, onAsked }: { set: CommentSetView; onAsked: () => void }) {
  const [question, setQuestion] = useState<TypedQuestion | null>(null);
  const [cost, setCost] = useState<JudgingCost | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const draft = question ? draftOf(question) : null;
  const complete = draft && !questionProblem(draft, 'The question') ? JSON.stringify(draft) : null;
  useEffect(() => {
    setCost(null);
    setError(null);
    if (!complete) return;
    let current = true;
    const timer = setTimeout(() => {
      commentsApi.questionCost(set.id, JSON.parse(complete)).then(
        (c) => current && setCost(c),
        (err: Error) => current && setError(err.message),
      );
    }, 300);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [set.id, complete]);
  const askable = set.posts.some((p) => p.reaction.judged + p.reaction.without + p.reaction.open > 0);
  if (set.questions.length >= MAX_QUESTIONS || !askable) return null;

  const ask = async (e: React.FormEvent) => {
    e.preventDefault();
    // What is wrong with typed words stands at the question already.
    if (!complete) return setError(untouched(question!) ? questionProblem(draft!, 'The question') : null);
    setBusy(true);
    setError(null);
    try {
      await commentsApi.addQuestion(set.id, draft!);
      setQuestion(null);
      onAsked();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!question) {
    return (
      <div className="space-y-1">
        <Button type="button" size="sm" onClick={() => setQuestion(typedQuestion())} icon={<Plus className="h-3.5 w-3.5" />}>
          Add a question
        </Button>
        {set.questions.length === 0 ? <p className="text-[12.5px] text-muted">{EXAMPLES}</p> : null}
      </div>
    );
  }
  return (
    <Card>
      <form onSubmit={(e) => void ask(e)} className="space-y-3 px-4 py-4 sm:px-5">
        {set.questions.length === 0 ? <p className="text-[12.5px] leading-relaxed text-muted">{UNMEASURED}</p> : null}
        <QuestionFields label="New question" value={question} onChange={setQuestion} onRemove={() => setQuestion(null)} />
        {cost ? (
          <p className="text-[13px] text-muted">
            {cost.blocked ??
              `Asking it about ${countWords(cost.comments, 'comment')} ${cost.costUsd === null ? 'costs money, but how much can’t be said now' : `costs ${costWords(cost.costUsd)}, a rough figure`}. The other answers stay as they are.`}
          </p>
        ) : null}
        {error ? <p className="text-[13px] text-bad">{error}</p> : null}
        <Button type="submit" variant="primary" size="sm" loading={busy}>
          Ask Jev
        </Button>
      </form>
    </Card>
  );
}
