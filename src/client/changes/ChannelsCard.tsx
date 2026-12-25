// What became of the channels between two readings (#163).

import React from 'react';
import { Card, CardHeader } from '../ui';
import { CHANNEL_WHY, type Changes, type ChannelChange } from '../../shared/changes';
import { countWords } from '../../shared/words';

const named = (c: { title: string; username: string | null }) => (
  <>
    <bdi className="font-medium">{c.title}</bdi>
    {c.username ? <span className="text-muted"> @{c.username}</span> : null}
  </>
);

function List({ title, note, channels }: { title: string; note: string; channels: ChannelChange[] }) {
  if (!channels.length) return null;
  return (
    <div>
      <p className="font-medium text-ink">
        {title} ({channels.length})
      </p>
      <p className="text-[12.5px] text-muted">{note}</p>
      <ul className="mt-1 space-y-1">
        {channels.map((c) => (
          <li key={c.tgId} className="break-words [overflow-wrap:anywhere]">
            {named(c)}: {c.why ? CHANNEL_WHY[c.why] : ''}
            {c.detail ? <span className="text-muted"> “{c.detail}”</span> : null}{' '}
            <span className="text-muted">
              ({countWords(c.state === 'new' ? c.posts.later : c.posts.earlier, 'post')})
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ChannelsCard({ changes }: { changes: Changes }) {
  const { channels, seeds } = changes;
  const both = channels.filter((c) => c.state === 'both');
  const renamed = both.filter((c) => c.renamed);
  if (channels.length > 0 && both.length === channels.length && !renamed.length && !seeds.added.length && !seeds.removed.length) {
    return (
      <Card>
        <CardHeader title="Channels" subtitle={`The same ${countWords(both.length, 'channel')} read both times.`} />
      </Card>
    );
  }
  return (
    <Card>
      <CardHeader title="Channels" subtitle={`${countWords(both.length, 'channel')} read both times.`} />
      <div className="space-y-4 px-5 py-4 text-[13px] text-ink">
        <List title="New" note="Read this time and not before." channels={channels.filter((c) => c.state === 'new')} />
        <List title="Gone" note="Read before and not this time. Their posts aren’t counted as missing." channels={channels.filter((c) => c.state === 'gone')} />
        {renamed.length ? (
          <div>
            <p className="font-medium text-ink">The same channel under another name ({renamed.length})</p>
            <ul className="mt-1 space-y-1">
              {renamed.map((c) => (
                <li key={c.tgId} className="break-words">
                  {c.renamed!.title ? (
                    <>
                      <bdi>{c.renamed!.title[0]}</bdi> is now called <bdi>{c.renamed!.title[1]}</bdi>.{' '}
                    </>
                  ) : null}
                  {c.renamed!.username ? (
                    <span className="text-muted">
                      {c.renamed!.username[0] ? `@${c.renamed!.username[0]}` : 'no public name'} → {c.renamed!.username[1] ? `@${c.renamed!.username[1]}` : 'no public name'}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {seeds.added.length || seeds.removed.length ? (
          <p className="break-words">
            The seeds changed.{seeds.added.length ? ` Added: ${seeds.added.join(', ')}.` : ''}
            {seeds.removed.length ? ` Removed: ${seeds.removed.join(', ')}.` : ''}
          </p>
        ) : null}
      </div>
    </Card>
  );
}
