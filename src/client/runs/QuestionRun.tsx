// The page of a run that reads a selection for a question. Its findings have a page of their own.

import React from 'react';
import { Table2 } from 'lucide-react';
import { Button, Stat, formatNumber } from '../ui';
import { JobPage, type JobProps } from './JobPage';
import { priceWords } from '../../shared/subscription';

export function QuestionRun(props: JobProps) {
  const { run } = props;
  const reading = run.stats.reading;
  const writing = run.stats.writingOnly;
  return (
    <JobPage
      {...props}
      title={writing ? { running: 'Writing an answer', done: 'Answer written' } : { running: 'Reading for a question', done: 'Posts read for a question' }}
      about={writing ? 'A model writes the answer from the findings; no post is read again.' : 'It reads the posts a selection kept; Telegram isn’t used.'}
      step={writing ? 'The answer is being written.' : 'Readers go through the posts.'}
      result={
        run.analysisId ? (
          <Button variant="primary" onClick={() => (window.location.hash = `#/analysis/${run.analysisId}`)} icon={<Table2 className="h-4 w-4" />}>
            Open the analysis
          </Button>
        ) : null
      }
      stats={
        <>
          {writing ? null : (
            <>
              <Stat label="Posts read" value={reading ? `${formatNumber(reading.postsRead)} of ${formatNumber(reading.posts)}` : '—'} />
              <Stat label="Findings" value={formatNumber(reading?.findings)} />
            </>
          )}
          <Stat label="Cost" value={priceWords(run.stats.cost.totalUsd, run.stats.cost.subscriptionTokens)} hint="For this question only." />
        </>
      }
    />
  );
}
