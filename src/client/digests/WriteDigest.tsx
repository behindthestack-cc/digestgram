// The offer to write a digest from a selection, with what to know before.

import React, { useState } from 'react';
import { PenLine } from 'lucide-react';
import { api } from '../api';
import { Button, Callout, formatNumber } from '../ui';
import type { SelectionDetail } from '../../shared/collections';

export function WriteDigest({ selection: s }: { selection: SelectionDetail }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const c = s.snapshot?.criteria;
  const unknownCriteria = !c || c.topicStatement.origin === 'unknown' || c.coverage.origin === 'unknown';

  const write = async () => {
    setBusy(true);
    setError(null);
    try {
      const { runId } = await api.writeDigest(s.id);
      window.location.hash = `#/run/${runId}`;
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-2">
      {s.stages.kept === 0 ? (
        <Callout tone="warn" title="This selection kept no post">
          Writing would end with “No posts survived filtering” and no digest. Lower the thresholds with “New selection” first.
        </Callout>
      ) : null}
      {unknownCriteria ? (
        <Callout tone="warn">
          What this selection asked for isn't fully known, so the digest's topic and coverage come from the project as it is now.
        </Callout>
      ) : null}
      <Button variant="primary" onClick={() => void write()} loading={busy} icon={<PenLine className="h-4 w-4" />}>
        Write digest
      </Button>
      <p className="text-[12.5px] text-muted">
        {s.stages.kept === 0
          ? 'There is no post to write from, so no model is asked and it costs nothing.'
          : `The models read the kept posts (${formatNumber(s.stages.kept)}), the strongest first and up to a limit, and write about this selection's topic in the project's sections and language. It costs money for the models, but nothing is read from Telegram.`}
      </p>
      {error ? <Callout tone="bad">{error}</Callout> : null}
    </div>
  );
}
