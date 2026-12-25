// The offer to write a digest from a selection, with what to know before.

import React, { useEffect, useState } from 'react';
import { PenLine } from 'lucide-react';
import { api } from '../api';
import { Button, Callout, formatNumber } from '../ui';
import { LengthSelect, LengthWarning, costSentence } from './LengthPicker';
import type { SelectionDetail } from '../../shared/collections';
import type { DigestLength, DigestPromptView } from '../../shared/digestLength';

export function WriteDigest({ selection: s, primary = true }: { selection: SelectionDetail; primary?: boolean }) {
  const [view, setView] = useState<DigestPromptView | null>(null);
  useEffect(() => {
    // Without it the digest is written with the project's last length, and no cost is said.
    api.digestPrompt('selections', s.id).then(setView, () => undefined);
  }, [s.id]);
  return <WriteDigestForm selection={s} primary={primary} view={view} />;
}

/** The button with its choice of length. `view` is null while the lengths and their costs load. */
export function WriteDigestForm({ selection: s, primary, view }: { selection: SelectionDetail; primary: boolean; view: DigestPromptView | null }) {
  const [picked, setPicked] = useState<DigestLength | null>(null);
  const length = picked ?? view?.length;
  const choice = view?.choices.find((c) => c.length === length);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const c = s.snapshot?.criteria;
  // A combined selection has none of its own: the writer is told the operation and both sides'.
  const unknownCriteria = !s.combination && !s.fromChanges && (!c || c.topicStatement.origin === 'unknown' || c.coverage.origin === 'unknown');

  const write = async () => {
    setBusy(true);
    setError(null);
    try {
      const { runId } = await api.writeDigest(s.id, picked ?? undefined);
      window.location.hash = `#/run/${runId}`;
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      {unknownCriteria ? (
        <Callout tone="warn">
          What this selection asked for isn't fully known, so the digest's topic and coverage come from the project as it is now.
        </Callout>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        {length ? <LengthSelect value={length} onChange={setPicked} className="!w-60 max-w-full" /> : null}
        <Button variant={primary ? 'primary' : 'secondary'} onClick={() => void write()} loading={busy} icon={<PenLine className="h-4 w-4" />}>
          Write digest
        </Button>
      </div>
      <LengthWarning choice={choice} />
      {s.combination ? <p className="text-[12.5px] text-muted">The writer is told how this selection was combined, with both sides’ criteria.</p> : null}
      <p className="text-[12.5px] text-muted">
        {s.stages.kept === 0
          ? 'It kept no post to write from: writing ends with “No posts survived filtering” and no digest, no model is asked, and it costs nothing.'
          : `Writes from the kept posts (${formatNumber(s.stages.kept)}): every one is read, the most important in full. ${choice ? costSentence(choice) : 'It costs money'}; nothing is read from Telegram.`}
      </p>
      {error ? <Callout tone="bad">{error}</Callout> : null}
    </div>
  );
}
