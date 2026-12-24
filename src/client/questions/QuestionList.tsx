// The questions asked before, as the selection's and the project's pages list them.

import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { Card, CardHeader, Pill, formatDateTime, formatNumber } from '../ui';
import { countWords } from '../../shared/words';
import type { QuestionSummary } from '../../shared/questions';
import { MadeFromItList } from '../madeFrom/MadeFromIt';
import { CitedBy } from '../madeFrom/ResultName';

export function QuestionRows({ questions, pick = false }: { questions: QuestionSummary[]; /** Two can be ticked to see them side by side. */ pick?: boolean }) {
  const [ticked, setTicked] = useState<string[]>([]);
  const pickable = pick && questions.length > 1;
  // The later tick replaces the earlier of two.
  const tick = (id: string, on: boolean) => setTicked((t) => (on ? [...t, id].slice(-2) : t.filter((x) => x !== id)));
  return (
    <div className="divide-y divide-rule">
      {pickable ? (
        <p className="flex flex-wrap items-center gap-x-3 px-5 py-2 text-[12.5px] text-muted">
          Tick two to see them side by side.
          {ticked.length === 2 ? (
            <a className="font-medium text-accent underline" href={`#/analyses/${ticked[0]}/${ticked[1]}`}>
              Open side by side
            </a>
          ) : null}
        </p>
      ) : null}
      {questions.map((q) => (
        <div key={q.id} className="hover:bg-[#f7f5ef]">
          <div className="flex items-start">
            {pickable ? (
              <input
                type="checkbox"
                className="mt-4 ms-5 shrink-0 cursor-pointer"
                aria-label={`Show side by side: ${q.question}`}
                checked={ticked.includes(q.id)}
                onChange={(e) => tick(q.id, e.target.checked)}
              />
            ) : null}
            <a href={`#/analysis/${q.id}`} className="block min-w-0 flex-1 px-5 py-3">
              <span className="line-clamp-2 text-[13.5px] font-medium break-words text-ink" dir="auto">
                {q.question}
              </span>
              <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12.5px] text-muted">
                {q.status === 'running' ? <Pill tone="accent">reading</Pill> : null}
                {q.status === 'incomplete' ? <Pill tone="warn">incomplete</Pill> : null}
                {q.madeFrom ? <Pill>findings taken over</Pill> : null}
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
          </div>
          {q.onlyCommented !== undefined && !q.only ? (
            <p className="px-5 pb-3 text-[12.5px] text-muted">Only posts with fetched comments, of {formatNumber(q.onlyCommented)}</p>
          ) : null}
          {q.only ? (
            <p className="px-5 pb-3 text-[12.5px] break-words text-muted [overflow-wrap:anywhere]">
              Only posts {q.onlyCommented === undefined ? '' : 'with fetched comments among those '}
              <CitedBy only={q.only} />
            </p>
          ) : null}
          <MadeFromItList items={q.madeFromIt} className="px-5 pb-3" />
        </div>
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
      <QuestionRows questions={questions} pick={of === 'selections'} />
    </Card>
  );
}
