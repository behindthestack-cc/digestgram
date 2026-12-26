// The page on which a question is asked of a selection, at #/selection/<id>/ask; with ?from=<analysis>
// the form starts from what that one was asked with.

import React, { useEffect, useState } from 'react';
import { api, loadFailure } from '../api';
import { Callout, Card, Spinner, formatNumber } from '../ui';
import { selectionName } from '../names';
import { QuestionForm } from '../questions/QuestionForm';
import { MADE } from '../questions/draft';
import { navigate } from '../navigation/route';
import { countWords } from '../../shared/words';
import type { SelectionDetail } from '../../shared/collections';
import type { QuestionFormData } from '../../shared/questionForm';

export function AskQuestionPage({ id, from, after = null, question = '', made = false }: { id: string; from: string | null; after?: string | null; question?: string; /** Fill the form with what the selection was made for (#149). */ made?: boolean }) {
  const [loaded, setLoaded] = useState<{ selection: SelectionDetail; form: QuestionFormData } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    Promise.all([api.selection(id), api.questionForm(id, from, after, made)])
      .then(([{ selection }, { form }]) => setLoaded({ selection, form }))
      .catch((err) => setError(loadFailure(err)));
  }, [id, from, after, made]);
  if (error) return <Callout tone="bad">{error}</Callout>;
  if (!loaded) return <Spinner />;
  const s = loaded.selection;
  const fewer = !loaded.form.after?.posts && loaded.form.commentSets?.some((set) => set.posts < s.stages.kept);
  return (
    <div className="max-w-2xl space-y-5">
      <header>
        <p className="text-[11.5px] font-semibold tracking-wider break-words text-muted uppercase">
          <a className="hover:text-accent" href={`#/project/${s.projectId}`}>
            {s.projectName || 'project'}
          </a>{' '}
          ·{' '}
          <a className="hover:text-accent" href={`#/selection/${s.id}`}>
            <bdi>{selectionName(s)}</bdi>
          </a>
        </p>
        <h1 className="mt-0.5 text-[22px] font-semibold tracking-tight text-ink">Ask a question</h1>
        <p className="mt-1 text-[13px] text-muted">
          {loaded.form.after?.posts
            ? 'The posts you choose below are read in'
            : s.stages.kept === 1
              ? 'The 1 post this selection kept is read in'
              : `All ${formatNumber(s.stages.kept)} posts this selection kept are read in`}{' '}
          full{fewer ? ', unless you choose only those with fetched comments' : ''}. You get a written answer and a table of what they say about your question, with quotes checked against the posts{loaded.form.commentSets?.length ? ' or comments they are from' : ''}.
        </p>
      </header>
      {s.stages.kept === 0 ? (
        <Callout tone="warn">
          This selection kept {countWords(0, 'post')}, so there is nothing to read.{' '}
          <a className="text-accent underline" href={`#/selection/${s.id}/new`}>
            Make a new selection
          </a>{' '}
          with lower thresholds or other criteria.
        </Callout>
      ) : null}
      <Card className="p-4 sm:p-5">
        <QuestionForm
          selectionId={s.id}
          data={loaded.form}
          kept={s.stages.kept}
          fromId={from ?? (made ? MADE : null)}
          question={question}
          onAsk={async (question) => navigate(`analysis/${(await api.askQuestion(s.id, question)).analysisId}`)}
        />
      </Card>
    </div>
  );
}
