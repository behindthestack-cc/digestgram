import { useEffect, useState } from 'react';
import { api } from '../api';
import { incompleteWarning } from '../../shared/selectionWarnings';
import type { Warning } from '../../shared/warnings';
import type { Id } from '../../shared/types';

/** The warning about a result made from this selection; null without one, or while it isn't known. */
export function useIncompleteInput(selectionId: Id | null | undefined): Warning | null {
  const [warning, setWarning] = useState<Warning | null>(null);
  useEffect(() => {
    setWarning(null);
    if (!selectionId) return;
    let over = false;
    // The page is about the result: a selection that can't be fetched only leaves the warning out.
    api
      .selection(selectionId)
      .then(({ selection }) => !over && setWarning(incompleteWarning(selection, selection.collection.status)))
      .catch(() => {});
    return () => {
      over = true;
    };
  }, [selectionId]);
  return warning;
}
