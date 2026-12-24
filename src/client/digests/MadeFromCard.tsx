// Which selection a digest was made from, and what shaped it. Outside the stored document.

import React from 'react';
import { Card, CardHeader } from '../ui';
import { Fact, SnapshotValue, textList } from '../SnapshotValue';
import { selectionName } from '../names';
import type { MadeFrom } from '../../shared/analyses';

const FIELD_WORDS: Record<string, string> = { topicStatement: 'topic', coverage: 'coverage', filterRules: 'filter rules' };

export function MadeFromCard({ madeFrom }: { madeFrom: MadeFrom | null }) {
  if (!madeFrom) {
    return (
      <Card>
        <CardHeader title="Selection" />
        <p className="px-5 py-4 text-[13px] text-muted">unknown: nothing was kept about which selection this digest came from.</p>
      </Card>
    );
  }
  const { selection, snapshot } = madeFrom;
  const taken = snapshot?.criteriaFromProject;
  const fromProject = taken?.origin === 'recorded' ? taken.recorded : [];
  return (
    <Card>
      <CardHeader title="Selection" />
      <div className="space-y-4 p-5 text-[13px]">
        <p>
          Made from{' '}
          <a className="text-accent underline break-words" href={`#/selection/${selection.id}`} dir="auto">
            {selectionName({ name: selection.name, runId: selection.name === null ? selection.id : null })}
          </a>
          .
        </p>
        {fromProject.length > 0 ? (
          <p className="text-warn">
            The selection didn't know its {fromProject.map((f) => FIELD_WORDS[f] ?? f).join(' and ')}, so this came from the project.
          </p>
        ) : null}
        {snapshot ? (
          <dl className="space-y-4">
            <Fact label="Coverage">
              <SnapshotValue value={snapshot.coverage} format={textList} />
            </Fact>
            <Fact label="Filter rules" help="Posts to leave out.">
              <SnapshotValue value={snapshot.filterRules} format={textList} />
            </Fact>
            <Fact label="Sections">
              <SnapshotValue value={snapshot.sections} format={textList} />
            </Fact>
            <Fact label="Source note">
              <SnapshotValue value={snapshot.sourceNote} format={(v) => v || 'none'} />
            </Fact>
            <Fact label="Language">
              <SnapshotValue value={snapshot.language} />
            </Fact>
          </dl>
        ) : (
          <p className="text-muted">What shaped it is unknown.</p>
        )}
      </div>
    </Card>
  );
}
