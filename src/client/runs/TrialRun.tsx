// The page of a run that tries a question on a few posts. Its result stands in the form of the question.

import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { Button, Stat, formatNumber } from '../ui';
import { formOfTrial } from '../questions/draft';
import { JobPage, type JobProps } from './JobPage';
import { priceWords } from '../../shared/subscription';

export function TrialRun(props: JobProps) {
  const { run } = props;
  const reading = run.stats.reading;
  const form = run.selectionId ? formOfTrial(run.selectionId, run.id) : null;
  return (
    <JobPage
      {...props}
      title={{ running: 'Trying a question', done: 'Question tried' }}
      about="It reads a few posts of a selection and writes no answer."
      step="Readers go through the posts."
      result={
        form ? (
          <Button variant="primary" onClick={() => (window.location.hash = form)} icon={<ArrowLeft className="h-4 w-4" />}>
            Back to the question
          </Button>
        ) : null
      }
      stats={
        <>
          <Stat label="Posts read" value={reading ? `${formatNumber(reading.postsRead)} of ${formatNumber(reading.posts)}` : '—'} />
          <Stat label="Findings" value={formatNumber(reading?.findings)} />
          <Stat label="Cost" value={priceWords(run.stats.cost.totalUsd, run.stats.cost.subscriptionTokens)} hint="For this trial only." />
        </>
      }
    />
  );
}
