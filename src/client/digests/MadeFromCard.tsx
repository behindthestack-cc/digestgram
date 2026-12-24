// Which selection a digest was made from, and what shaped it. Outside the stored document.

import React from 'react';
import { Card, CardHeader } from '../ui';
import { Fact, SnapshotValue, textList } from '../SnapshotValue';
import { selectionName } from '../names';
import { digestSettings } from './digestSettings';
import type { MadeFrom } from '../../shared/analyses';
import { LANGUAGES, isLanguageCode } from '../../shared/languages';
import { valueOf } from '../../shared/snapshotValue';

const FIELD_WORDS: Record<string, string> = { topicStatement: 'topic', coverage: 'coverage', filterRules: 'filter rules' };

const languageName = (v: string) => (isLanguageCode(v) ? LANGUAGES[v].label : v === 'auto' ? 'that of the posts' : v);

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
  const fromProject = valueOf(snapshot?.criteriaFromProject) ?? [];
  return (
    <Card>
      <CardHeader title="Selection" />
      <div className="space-y-4 p-5 text-[13px]">
        <p>
          Made from the selection “
          <a className="text-accent underline break-words" href={`#/selection/${selection.id}`} dir="auto">
            {selectionName(selection)}
          </a>
          ”.
        </p>
        {fromProject.length > 0 ? (
          <p className="text-warn">
            What the selection asked for isn't fully known. Taken from the project instead:{' '}
            {fromProject.map((f) => FIELD_WORDS[f] ?? f).join(', ')}.
          </p>
        ) : null}
        {snapshot ? (
          <>
            <dl className="space-y-4">
              <Fact label="Topic">
                <SnapshotValue value={snapshot.topicStatement} format={(v) => <span dir="auto">{v}</span>} />
              </Fact>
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
                <SnapshotValue value={snapshot.sourceNote} format={(v) => (v ? <span dir="auto">{v}</span> : 'none')} />
              </Fact>
              <Fact label="Language">
                <SnapshotValue value={snapshot.language} format={languageName} />
              </Fact>
            </dl>
            <details>
              <summary className="cursor-pointer font-medium text-accent">Models, window and limits</summary>
              <dl className="mt-3 space-y-4">
                {digestSettings(snapshot).map(({ label, help, value, format }) => (
                  <Fact key={label} label={label} help={help}>
                    <SnapshotValue value={value} format={format} />
                  </Fact>
                ))}
              </dl>
            </details>
          </>
        ) : (
          <p className="text-muted">What shaped it is unknown.</p>
        )}
      </div>
    </Card>
  );
}
