// The page of a run that is a scope check. Its result has a page of its own.

import React, { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { Button, Stat, formatNumber, formatUsd } from '../ui';
import { JobPage, type JobProps } from '../runs/JobPage';
import type { ScopeCheckView } from '../../shared/scopeCheck';
import { scopeApi } from './api';

export function ScopeCheckRun(props: JobProps) {
  const { run } = props;
  const [check, setCheck] = useState<ScopeCheckView | null>(null);
  useEffect(() => {
    if (!run.selectionId) return;
    // The check of this run is one of the selection's; the details page is reached from there.
    scopeApi.byRun(run.id).then(
      (r) => setCheck(r.check),
      () => {},
    );
  }, [run.id, run.status, run.selectionId]);
  const estimate = run.stats.estimate;
  return (
    <JobPage
      {...props}
      title={{ running: 'Checking a question', done: 'Question checked' }}
      about="It asks Jev about a sample of the posts of a selection and changes nothing."
      step="Jev reads the sample."
      result={
        check ? (
          <Button variant="primary" onClick={() => (window.location.hash = `#/scope-check/${check.id}`)} icon={<ArrowRight className="h-4 w-4" />}>
            The result of the check
          </Button>
        ) : null
      }
      stats={
        <>
          <Stat label="Posts to ask" value={formatNumber(estimate?.posts)} />
          <Stat label="Requests" value={formatNumber(run.stats.cost.jevCalls)} />
          <Stat label="Cost" value={formatUsd(run.stats.cost.totalUsd)} hint="For this check only." />
        </>
      }
    />
  );
}
