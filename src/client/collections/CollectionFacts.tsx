// What shaped a collection, from its snapshot: the few that matter first, the rest one click away.

import React from 'react';
import { Card, CardHeader, formatDateTime } from '../ui';
import { Fact, SnapshotValue, textList } from '../SnapshotValue';
import { windowLength } from '../names';
import type { CollectionSnapshot } from '../../server/snapshot';

export function CollectionFacts({ snapshot }: { snapshot: CollectionSnapshot | null }) {
  if (!snapshot) {
    return (
      <Card>
        <CardHeader title="What the walk asked for" />
        <p className="px-5 py-5 text-[13px] text-muted">unknown: nothing was kept about how this collection was made.</p>
      </Card>
    );
  }
  const { walkTopic, seeds, window, walk, joinCap, gate, walkThresholds } = snapshot;
  return (
    <Card>
      <CardHeader title="What the walk asked for" subtitle="These values were kept when the collection was made. Later changes to the project don't change them." />
      <div className="space-y-4 p-5">
        <dl className="space-y-4">
          <Fact label="Walk topic" help="Decides which channels the walk goes to and, so far, which posts were kept.">
            <SnapshotValue value={walkTopic.topicStatement} format={(v) => <span dir="auto">{v}</span>} />
          </Fact>
          <Fact label="Coverage">
            <SnapshotValue value={walkTopic.coverage} format={textList} />
          </Fact>
          <Fact label="Seed channels" help="Where the walk started.">
            <SnapshotValue value={seeds} format={(list) => textList(list.map((s) => (s.username ? `${s.title} (@${s.username})` : s.title)))} />
          </Fact>
          <Fact label="Window" help="How far back posts were read.">
            {windowLength(window)}
            <span className="block text-[12.5px] text-muted">
              from <SnapshotValue value={window.sinceUnix} format={(s) => formatDateTime(new Date(s * 1000).toISOString())} />
            </span>
          </Fact>
        </dl>
        <details>
          <summary className="cursor-pointer text-[13px] font-medium text-accent">All walk settings</summary>
          <dl className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Fact label="Filter rules">
              <SnapshotValue value={walkTopic.filterRules} format={textList} />
            </Fact>
            <Fact label="Window length in hours">
              <SnapshotValue value={window.hours} />
            </Fact>
            <Fact label="Depth" help="How many hops from the seeds.">
              <SnapshotValue value={walk.depth} />
            </Fact>
            <Fact label="Posts per channel">
              <SnapshotValue value={walk.postsPerChannel} />
            </Fact>
            <Fact label="Similar channels per channel">
              <SnapshotValue value={walk.maxSimilarPerChannel} />
            </Fact>
            <Fact label="Most channels">
              <SnapshotValue value={walk.maxChannelsTotal} />
            </Fact>
            <Fact label="Walk: relevance threshold" help="The score a post needed to count for its channel when the walk decided where to go.">
              <SnapshotValue value={walkThresholds.relevanceThreshold} />
            </Fact>
            <Fact label="Walk: substance threshold">
              <SnapshotValue value={walkThresholds.minSignal} />
            </Fact>
            <Fact label="Join cap" help="The most channels the walk may expand.">
              <SnapshotValue value={joinCap} />
            </Fact>
            <Fact label="Gate: posts a channel needs">
              <SnapshotValue value={gate.expandMinKeptPosts} />
            </Fact>
            <Fact label="Gate: channel score needed">
              <SnapshotValue value={gate.expandMinChannelScore} />
            </Fact>
            <Fact label="Gate: posts the score is measured on">
              <SnapshotValue value={gate.gateSamplePosts} />
            </Fact>
          </dl>
        </details>
      </div>
    </Card>
  );
}
