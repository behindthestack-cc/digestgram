// What shaped a selection, from its snapshot: the criteria, thresholds and model first.

import React from 'react';
import { Card, CardHeader, breakableId } from '../ui';
import { Fact, SnapshotValue, textList, yesNo } from '../SnapshotValue';
import type { SelectionSnapshot } from '../../server/snapshot';

export function SelectionFacts({ snapshot }: { snapshot: SelectionSnapshot | null }) {
  if (!snapshot) {
    return (
      <Card>
        <CardHeader title="Criteria" />
        <p className="px-5 py-5 text-[13px] text-muted">unknown: nothing was kept about how this selection was made.</p>
      </Card>
    );
  }
  const { criteria, thresholds, jev, prefilter } = snapshot;
  return (
    <Card>
      <CardHeader title="Criteria" subtitle="What this selection asked of each post. Kept with the selection: later changes to the project don't change these values." />
      <div className="space-y-4 p-5">
        <dl className="space-y-4">
          <Fact label="Topic">
            <SnapshotValue value={criteria.topicStatement} format={(v) => <span dir="auto">{v}</span>} />
          </Fact>
          <Fact label="Coverage">
            <SnapshotValue value={criteria.coverage} format={textList} />
          </Fact>
          <Fact label="Filter rules" help="Posts to leave out.">
            <SnapshotValue value={criteria.filterRules} format={textList} />
          </Fact>
          <Fact label="Relevance threshold" help="A post needs at least this score (0 to 1) for how much it is on the topic.">
            <SnapshotValue value={thresholds.relevanceThreshold} />
          </Fact>
          <Fact label="Signal threshold" help="A post needs at least this score (0 to 1) for how much substance it has.">
            <SnapshotValue value={thresholds.minSignal} />
          </Fact>
          <Fact label="Model" help="Jev, the model that answered about each post.">
            <SnapshotValue value={jev.model} format={breakableId} />
          </Fact>
        </dl>
        <details>
          <summary className="cursor-pointer text-[13px] font-medium text-accent">All prefilter and Jev settings</summary>
          <dl className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Fact label="Kinds of post dropped">
              <SnapshotValue value={snapshot.dropKinds} format={(k) => (k.length ? k.join(', ') : 'none')} />
            </Fact>
            <Fact label="Wording of the questions" help="Changes when Jev is asked in other words.">
              <SnapshotValue value={snapshot.wording} />
            </Fact>
            <Fact label="Jev on">
              <SnapshotValue value={jev.enabled} format={yesNo} />
            </Fact>
            <Fact label="Ask for the kind of post">
              <SnapshotValue value={jev.askKind} format={yesNo} />
            </Fact>
            <Fact label="Characters per post sent">
              <SnapshotValue value={jev.maxCharsPerPost} />
            </Fact>
            <Fact label="Posts per request">
              <SnapshotValue value={jev.maxPostsPerRequest} />
            </Fact>
            <Fact label="Characters per request">
              <SnapshotValue value={jev.maxCharsPerRequest} />
            </Fact>
            <Fact label="Shortest text kept">
              <SnapshotValue value={prefilter.minTextLength} />
            </Fact>
            <Fact label="Fewest views">
              <SnapshotValue value={prefilter.minViews} />
            </Fact>
            <Fact label="Drop forwards">
              <SnapshotValue value={prefilter.dropForwards} format={yesNo} />
            </Fact>
            <Fact label="Drop posts that are only a link">
              <SnapshotValue value={prefilter.dropLinkOnly} format={yesNo} />
            </Fact>
            <Fact label="Drop adverts">
              <SnapshotValue value={prefilter.dropAdPatterns} format={yesNo} />
            </Fact>
            <Fact label="Advert patterns">
              <SnapshotValue value={prefilter.adPatterns} format={textList} />
            </Fact>
            <Fact label="Near-duplicate threshold">
              <SnapshotValue value={prefilter.nearDuplicateThreshold} />
            </Fact>
            <Fact label="Languages allowed">
              <SnapshotValue value={prefilter.languages} format={(l) => (l.length ? l.join(', ') : 'all')} />
            </Fact>
            <Fact label="Fewest letters for a link post">
              <SnapshotValue value={prefilter.linkOnlyMinLetters} />
            </Fact>
            <Fact label="Fewest letters to tell a script">
              <SnapshotValue value={prefilter.scriptMinLetters} />
            </Fact>
            <Fact label="Share of a script needed">
              <SnapshotValue value={prefilter.scriptMinShare} />
            </Fact>
            <Fact label="Duplicate hash bits">
              <SnapshotValue value={prefilter.simhashBits} />
            </Fact>
            <Fact label="Duplicate word groups">
              <SnapshotValue value={prefilter.shingles} format={(s) => s.map((x) => `${x.size} words from ${x.minWords}`).join(', ')} />
            </Fact>
            <Fact label="Scripts of languages">
              <SnapshotValue value={prefilter.languageScripts} format={(s) => Object.entries(s).map(([l, x]) => `${l}: ${x}`).join(', ')} />
            </Fact>
          </dl>
        </details>
      </div>
    </Card>
  );
}
