// What a run's page says about the selection it made, once it has ended.

import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { Warnings } from '../warnings/Warnings';
import { QuietGap, quietGap, selectionWarnings } from '../warnings/ofSelection';
import type { SelectionDetail } from '../../shared/collections';

/** The selection of an ended run; null while there is none, or it can't be had. */
export function useMadeSelection(selectionId: string | null, running: boolean): SelectionDetail | null {
  const [selection, setSelection] = useState<SelectionDetail | null>(null);
  useEffect(() => {
    // While it runs, a post without an answer may just be waiting for its turn.
    if (!selectionId || running) return;
    let left = false;
    api.selection(selectionId).then(
      (r) => {
        if (!left) setSelection(r.selection);
      },
      () => {
        /* without it only the warnings and a few links are missing */
      },
    );
    return () => {
      left = true;
    };
  }, [selectionId, running]);
  return selection;
}

export function AfterRun({ selection: s }: { selection: SelectionDetail }) {
  return (
    <>
      <Warnings warnings={selectionWarnings(s, s.collection.status)} selectionId={s.id} projectId={s.projectId} />
      {quietGap(s) ? <QuietGap selectionId={s.id} /> : null}
    </>
  );
}
