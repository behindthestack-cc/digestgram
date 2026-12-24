// The page on which a question is asked of a selection.

import React, { useEffect, useState } from 'react';
import { api, loadFailure } from '../api';
import { Callout, Card, Spinner, formatNumber } from '../ui';
import { selectionName } from '../names';
import { QuestionForm, questionOf, type Question } from '../questions/QuestionForm';
import { navigate } from '../App';
import { countWords } from '../../shared/words';
import type { SelectionDetail } from '../../shared/collections';

/** With `from`, the form is filled in with what that analysis was asked. */
export function AskQuestionPage({ id, from }: { id: string; from: string | null }) {
  const [loaded, setLoaded] = useState<{ selection: SelectionDetail; language: string; initial?: Question } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api
      .selection(id)
      .then(async ({ selection }) => {
        const { project } = await api.project(selection.projectId);
        const initial = from ? questionOf((await api.analysis(from)).analysis) : undefined;
        setLoaded({ selection, language: project.settings.language, initial });
      })
      .catch((err) => setError(loadFailure(err)));
  }, [id, from]);
  if (error) return <Callout tone="bad">{error}</Callout>;
  if (!loaded) return <Spinner />;
  const s = loaded.selection;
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
          {s.stages.kept === 1 ? 'The 1 post this selection kept is read' : `All ${formatNumber(s.stages.kept)} posts this selection kept are read`} in
          full. You get a table of what they say about your question, with quotes checked against the posts. It costs money; nothing is read
          from Telegram.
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
      <Card className="p-5">
        <QuestionForm
          projectLanguage={loaded.language}
          initial={loaded.initial}
          onAsk={async (question) => navigate(`analysis/${(await api.askQuestion(s.id, question)).analysisId}`)}
        />
      </Card>
    </div>
  );
}
