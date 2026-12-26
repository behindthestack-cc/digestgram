import React from 'react';
import { Pill } from '../ui';
import type { RunSummary } from '../../shared/types';

export function RunStatus({ status }: { status: RunSummary['status'] }) {
  if (status === 'running') {
    return (
      <Pill tone="accent">
        <span className="h-1.5 w-1.5 animate-pulse-dot rounded-full bg-accent" /> running
      </Pill>
    );
  }
  if (status === 'done') return <Pill tone="ok">done</Pill>;
  if (status === 'cancelled') return <Pill tone="warn">cancelled</Pill>;
  return <Pill tone="bad">failed</Pill>;
}
