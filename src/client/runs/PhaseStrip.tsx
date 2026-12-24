// The steps of a walk's run, and how far it got.

import React from 'react';
import { ArrowRight } from 'lucide-react';
import { Card, cx } from '../ui';
import type { RunEvent, RunPhase, RunSummary } from '../../shared/types';

const PHASES: { id: RunPhase; label: string }[] = [
  { id: 'resolve_seeds', label: 'Seeds' },
  { id: 'crawl', label: 'Walk' },
  { id: 'jev', label: 'Jev' },
  { id: 'llm_filter', label: 'Filter' },
  { id: 'write', label: 'Write' },
  { id: 'proofread', label: 'Proofread' },
  { id: 'render', label: 'Render' },
];

// With a walk topic of its own, the criteria are asked after the walk, which is Jev's step too.
// The readers have the place the filter model had.
const SLOTS: Partial<Record<string, RunPhase>> = { select: 'jev', read: 'llm_filter' };
const indexOfPhase = (phase: unknown) => PHASES.findIndex((p) => p.id === (SLOTS[phase as string] ?? phase));

/** A run of before the readers, which shows its steps as it did: it ran the filter model, or wrote without one. */
function hadFilterStep(events: RunEvent[]) {
  const began = (...phases: string[]) => events.some((e) => e.type === 'phase' && phases.includes(e.data?.phase as string));
  return began('llm_filter') || (began('write') && !began('read'));
}

export function PhaseStrip({
  status,
  phase,
  events,
  digest = true,
  selected = false,
}: {
  status: RunSummary['status'];
  phase: RunPhase;
  events: RunEvent[];
  /** False for a run that writes no digest: its steps end with Jev's. */
  digest?: boolean;
  /** The selection is finished, so that a run without a digest got through all its steps, however it ended. */
  selected?: boolean;
}) {
  const skipped = events.some((e) => e.type === 'phase' && e.data?.phase === 'proofread' && e.data?.skipped === true);
  const ended = status === 'failed' || status === 'cancelled';
  const readStep = hadFilterStep(events) ? 'Filter' : 'Read';
  const phases = digest ? PHASES : PHASES.slice(0, indexOfPhase('jev') + 1);
  // A run that ended early says in its log how far it got; its own phase then only says that it ended.
  const at = !digest && selected
    ? phases.length
    : ended
    ? Math.max(-1, ...events.filter((e) => e.type === 'phase').map((e) => indexOfPhase(e.data?.phase)))
    : status === 'done'
      ? phases.length
      : indexOfPhase(phase);
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2 px-5 py-4">
        {phases.map((p, i) => {
          const state = i < at ? 'done' : i === at ? (ended ? 'stopped' : 'active') : 'todo';
          return (
            <React.Fragment key={p.id}>
              <span
                data-state={state}
                className={cx(
                  'flex items-center gap-2 rounded-full px-3 py-1 text-[12.5px]',
                  state === 'active' && 'bg-accent-soft font-medium text-accent',
                  state === 'done' && 'bg-ok-soft text-ok',
                  state === 'stopped' && 'bg-bad-soft font-medium text-bad',
                  state === 'todo' && 'bg-[#f3f0e9] text-muted',
                )}
              >
                {state === 'active' ? <span className="h-1.5 w-1.5 animate-pulse-dot rounded-full bg-accent" /> : null}
                {p.id === 'llm_filter' ? readStep : p.label}
                {state === 'stopped' ? ' (stopped here)' : ''}
                {p.id === 'proofread' && skipped ? ' (skipped)' : ''}
              </span>
              {i < phases.length - 1 ? <ArrowRight className="h-3.5 w-3.5 text-rule" /> : null}
            </React.Fragment>
          );
        })}
      </div>
    </Card>
  );
}
