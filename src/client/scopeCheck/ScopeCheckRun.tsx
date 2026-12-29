// The page of a run that is a scope check. Its result has a page of its own.

import React from 'react';
import { ArrowRight } from 'lucide-react';
import { Button, Stat, formatNumber } from '../ui';
import { JobPage, type JobProps } from '../runs/JobPage';
import { priceWords } from '../../shared/subscription';

export function ScopeCheckRun(props: JobProps) {
  const { run } = props;
  const checkId = run.stats.scopeCheckId;
  const estimate = run.stats.estimate;
  const ofCriteria = run.stats.scopeCheckAbout === 'criteria';
  return (
    <JobPage
      {...props}
      title={ofCriteria ? { running: 'Checking a digest’s selection', done: 'Selection checked' } : { running: 'Checking a question', done: 'Question checked' }}
      about={
        ofCriteria
          ? 'It takes Jev’s stored answers on the posts of a selection, lets a second model read some of them, and changes nothing.'
          : 'It asks Jev about a sample of the posts of a selection, lets a second model read the unclear ones, and changes nothing.'
      }
      step={ofCriteria ? 'A second model reads.' : 'Jev reads the sample.'}
      result={
        checkId && run.selectionId ? (
          <Button variant="primary" onClick={() => (window.location.hash = `#/scope-check/${checkId}`)} icon={<ArrowRight className="h-4 w-4" />}>
            The result of the check
          </Button>
        ) : null
      }
      stats={
        <>
          <Stat label={ofCriteria ? 'Posts judged' : 'Posts to ask'} value={formatNumber(estimate?.posts)} />
          <Stat label="Requests" value={formatNumber(run.stats.cost.jevCalls + run.stats.cost.chatCalls)} />
          <Stat label="Cost" value={priceWords(run.stats.cost.totalUsd, run.stats.cost.subscriptionTokens)} hint="For this check only." />
        </>
      }
    />
  );
}
