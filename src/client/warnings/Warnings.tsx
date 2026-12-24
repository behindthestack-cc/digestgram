// The warnings of a selection, each with a button that starts what it suggests. They can be closed,
// and they disable nothing.

import React, { useState } from 'react';
import { X } from 'lucide-react';
import { Callout } from '../ui';
import type { Warning, WarningStep } from '../../shared/warnings';

const LINK = 'inline-flex rounded-md border border-rule bg-card px-2.5 py-1.5 text-[13px] font-medium text-ink hover:bg-[#f3f0e9]';

function hrefOf(step: WarningStep, selectionId?: string, projectId?: string): string | null {
  if (step === 'walk_again') return projectId ? `#/project/${projectId}` : null;
  if (!selectionId) return null;
  const sub = { ask_again: '/ask-again', looser: '/looser', stricter: '/stricter', new_selection: '' }[step];
  return `#/selection/${selectionId}/new${sub}`;
}

export function Warnings({
  warnings,
  selectionId,
  projectId,
  onStep,
}: {
  warnings: Warning[];
  selectionId?: string;
  projectId?: string;
  /** Takes the steps that the page can take itself; it returns false for those it can't. */
  onStep?: (step: WarningStep) => (() => void) | null;
}) {
  const [closed, setClosed] = useState<string[]>([]);
  return (
    <>
      {warnings
        .filter((w) => !closed.includes(w.kind))
        .map((w) => {
          const here = onStep?.(w.step) ?? null;
          const href = hrefOf(w.step, selectionId, projectId);
          return (
            <div key={w.kind} className="relative">
              <Callout tone="warn" title={<span className="block pr-7">{w.title}</span>}>
                <p>
                  {w.unusual} {w.meaning}
                </p>
                <p className="mt-1">{w.tryThis}</p>
                {here ? (
                  <button type="button" onClick={here} className={`mt-2 cursor-pointer ${LINK}`}>
                    {w.button}
                  </button>
                ) : href ? (
                  <a href={href} className={`mt-2 ${LINK}`}>
                    {w.button}
                  </a>
                ) : null}
              </Callout>
              <button
                type="button"
                aria-label="Close this warning"
                onClick={() => setClosed([...closed, w.kind])}
                className="absolute top-2 right-2 cursor-pointer rounded p-1 text-muted hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          );
        })}
    </>
  );
}
