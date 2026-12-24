// The page of a run that reads a selection for a question. Its findings have a page of their own.

import React from 'react';
import { Table2 } from 'lucide-react';
import { Button, Stat, formatNumber, formatUsd } from '../ui';
import { JobPage, type JobProps } from './JobPage';

export function QuestionRun(props: JobProps) {
  const { run } = props;
  const reading = run.stats.reading;
  return (
    <JobPage
      {...props}
      title={{ running: 'Reading for a question', done: 'Question answered from the posts' }}
      about="It reads the posts a selection kept; Telegram isn’t used."
      step="Readers go through the posts."
      result={
        run.analysisId ? (
          <Button variant="primary" onClick={() => (window.location.hash = `#/analysis/${run.analysisId}`)} icon={<Table2 className="h-4 w-4" />}>
            Open findings
          </Button>
        ) : null
      }
      stats={
        <>
          <Stat label="Posts read" value={reading ? `${formatNumber(reading.postsRead)} of ${formatNumber(reading.posts)}` : '—'} />
          <Stat label="Findings" value={formatNumber(reading?.findings)} />
          <Stat label="Cost" value={formatUsd(run.stats.cost.totalUsd)} hint="For this question only." />
        </>
      }
    />
  );
}
