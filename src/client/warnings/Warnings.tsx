// The warnings of a selection, each with a button that starts what it suggests. They can be closed,
// and they disable nothing.

import React, { useState } from 'react';
import { X } from 'lucide-react';
import { Callout } from '../ui';
import type { Advice, Warning, WarningStep } from '../../shared/warnings';

const LINK = 'inline-flex rounded-md border border-rule bg-card px-2.5 py-1.5 text-[13px] font-medium text-ink hover:bg-[#f3f0e9]';

function hrefOf(step: WarningStep, selectionId?: string, projectId?: string): string | null {
  if (step === 'walk_again') return projectId ? `#/project/${projectId}` : null;
  if (!selectionId) return null;
  if (step === 'open_selection') return `#/selection/${selectionId}`;
  const sub = { ask_again: '/ask-again', looser: '/looser', stricter: '/stricter', new_selection: '' }[step];
  return `#/selection/${selectionId}/new${sub}`;
}

/** What was closed stays closed, because a selection never changes. */
const closedKey = (selectionId: string) => `bd.warnings.closed.${selectionId}`;

function readClosed(selectionId: string): string[] {
  try {
    return window.localStorage.getItem(closedKey(selectionId))?.split(',') ?? [];
  } catch {
    return [];
  }
}

function keepClosed(selectionId: string, kinds: string[]): void {
  try {
    window.localStorage.setItem(closedKey(selectionId), kinds.join(','));
  } catch {
    /* private mode: closed as long as the page is open */
  }
}

export function Warnings({
  warnings,
  selectionId,
  projectId,
  onStep,
}: {
  warnings: (Warning | Advice)[];
  selectionId?: string;
  projectId?: string;
  /** The steps that the page can take itself; null for those it can't. */
  onStep?: (step: WarningStep) => (() => void) | null;
}) {
  const [closed, setClosed] = useState<string[]>(() => (selectionId ? readClosed(selectionId) : []));
  const close = (kind: string) => {
    const next = [...closed, kind];
    setClosed(next);
    if (selectionId) keepClosed(selectionId, next);
  };
  return (
    <>
      {warnings
        .filter((w) => !closed.includes(w.kind))
        .map((w) => {
          const action = 'step' in w ? w : null;
          const here = action ? onStep?.(action.step) ?? null : null;
          const href = action ? hrefOf(action.step, selectionId, projectId) : null;
          return (
            <div key={w.kind} className="relative">
              <Callout tone="warn" title={<span className="block pr-7">{w.title}</span>}>
                <p>
                  {w.unusual}
                  {action ? ` ${action.meaning}` : ''}
                </p>
                <p className="mt-1">{w.tryThis}</p>
                {here ? (
                  <button type="button" onClick={here} className={`mt-2 cursor-pointer ${LINK}`}>
                    {action!.button}
                  </button>
                ) : href ? (
                  <a href={href} className={`mt-2 ${LINK}`}>
                    {action!.button}
                  </a>
                ) : null}
              </Callout>
              <button
                type="button"
                aria-label="Close this warning"
                onClick={() => close(w.kind)}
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
