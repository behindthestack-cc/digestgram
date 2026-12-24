// The walk topic on the project's page, with its own save.

import React, { useState } from 'react';
import { Button } from '../ui';
import { walkTopicToSave, type WalkTopic } from '../../shared/walkTopic';
import { NO_WALK_TOPIC, WalkTopicFields } from './WalkTopicFields';

export function ProjectWalkTopic({
  saved,
  same,
  jevOff,
  saving,
  onSave,
}: {
  saved: WalkTopic | undefined;
  /** The next run asks Jev no second question, so it changes nothing. */
  same: boolean;
  jevOff: boolean;
  saving: boolean;
  onSave: (topic: WalkTopic | null) => void;
}) {
  const [draft, setDraft] = useState<WalkTopic>(saved ?? NO_WALK_TOPIC);
  const next = walkTopicToSave(draft);
  const changed = JSON.stringify(next) !== JSON.stringify(saved ?? null);
  return (
    <WalkTopicFields value={draft} onChange={setDraft}>
      {same && !changed ? (
        <p className="text-[12.5px] text-muted">
          {jevOff
            ? 'Jev is switched off in the config file, so nothing is asked and this changes nothing for now.'
            : 'This asks Jev the same as your criteria do, so it changes nothing: Jev is asked once.'}
        </p>
      ) : null}
      {changed ? (
        <Button size="sm" variant="primary" loading={saving} onClick={() => onSave(next)}>
          Save walk topic
        </Button>
      ) : null}
    </WalkTopicFields>
  );
}
