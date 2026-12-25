// The way from a finding to both versions of its edited post or comment (#164): code can't tell what
// an edit turned round, so the user looks.

import React, { useEffect, useRef, useState } from 'react';
import { Button, Callout, Spinner } from '../ui';
import { loadFailure } from '../api';
import { EditedPost } from '../changes/EditedPost';
import { newsApi } from './api';
import type { TextVersions } from '../../shared/findingNews';

interface Of {
  analysisId: string;
  since: string;
  /** Which of the two analyses the finding is of. */
  of: 'now' | 'before';
  number: number;
}

export function BothVersions(props: Of) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="block cursor-pointer text-start text-[12.5px] text-accent underline" onClick={() => setOpen(true)}>
        Both versions
      </button>
      {open ? <Versions {...props} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function Versions({ analysisId, since, of, number, onClose }: Of & { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [texts, setTexts] = useState<TextVersions | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    ref.current?.showModal();
    newsApi.versions(analysisId, since, of, number).then(setTexts, (err) => setError(loadFailure(err)));
  }, [analysisId, since, of, number]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-label={`Both versions of the text of finding ${number}`}
      className="m-auto max-h-[85vh] w-[min(56rem,calc(100vw-1.5rem))] overflow-y-auto rounded-lg border border-rule bg-card p-5 text-ink backdrop:bg-ink/40"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[15px] font-semibold">
          Both versions, finding #{number} {of === 'now' ? 'of this analysis' : 'of the earlier analysis'}
        </h2>
        <Button size="sm" onClick={() => ref.current?.close()} autoFocus>
          Close
        </Button>
      </div>
      {error ? <Callout tone="bad">{error}</Callout> : texts ? <EditedPost before={texts.before} after={texts.now} /> : <Spinner />}
    </dialog>
  );
}
