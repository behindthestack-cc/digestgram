// The questions asked before, as the selection's and the project's pages list them.

import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { Card, CardHeader, Pill, formatDateTime, formatNumber } from '../ui';
import { countWords } from '../../shared/words';
import type { QuestionSummary } from '../../shared/questions';

export function QuestionRows({ questions }: { questions: QuestionSummary[] }) {
  return (
    <div className="divide-y divide-rule">
      {questions.map((q) => (
        <a key={q.id} href={`#/analysis/${q.id}`} className="block px-5 py-3 hover:bg-[#f7f5ef]">
          <span className="line-clamp-2 text-[13.5px] font-medium break-words text-ink" dir="auto">
            {q.question}
          </span>
          <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12.5px] text-muted">
            {q.status === 'running' ? <Pill tone="accent">reading</Pill> : null}
            {q.status === 'incomplete' ? <Pill tone="warn">incomplete</Pill> : null}
            <span>
              {q.status === 'finished'
                ? `${countWords(q.posts, 'post')} read`
                : `${formatNumber(q.postsRead)} of ${countWords(q.posts, 'post')} read`}{' '}
              · {countWords(q.findings, 'finding')} · {formatDateTime(q.createdAt)}
              {q.prompt ? (
                <>
                  {' · '}
                  <bdi>{q.prompt.name}</bdi>
                </>
              ) : null}
            </span>
          </span>
        </a>
      ))}
    </div>
  );
}

/** The card of a selection's or a project's questions; nothing while there is none. */
export function Questions({ of, id }: { of: 'selections' | 'projects'; id: string }) {
  const [questions, setQuestions] = useState<QuestionSummary[]>([]);
  useEffect(() => {
    // Without the list the page still shows the rest.
    api.questions(of, id).then((r) => setQuestions(r.analyses), () => {});
  }, [of, id]);
  if (questions.length === 0) return null;
  return (
    <Card>
      <CardHeader title={`Questions (${formatNumber(questions.length)})`} />
      <QuestionRows questions={questions} />
    </Card>
  );
}
