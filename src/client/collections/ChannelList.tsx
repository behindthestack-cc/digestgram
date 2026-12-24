// The channels of a collection, level by level, with what the walk decided about each.

import React from 'react';
import { Card, CardHeader, Pill, formatNumber } from '../ui';
import { ChannelStatus } from '../pages/Run';
import type { ChannelRecord } from '../../shared/types';

export function ChannelList({ channels }: { channels: ChannelRecord[] }) {
  const byDepth = new Map<number, ChannelRecord[]>();
  for (const c of channels) byDepth.set(c.depth, [...(byDepth.get(c.depth) ?? []), c]);
  return (
    <Card>
      <CardHeader
        title={`Channels by depth (${formatNumber(channels.length)})`}
        subtitle="Depth 0 is the seed channels; depth 1 is what Telegram calls similar to them, and so on. A channel is expanded (its similar channels are asked for) when enough of its posts pass the gate."
      />
      {channels.length === 0 ? <p className="px-5 py-6 text-[13px] text-muted">No channels were read.</p> : null}
      <div className="divide-y divide-rule">
        {[...byDepth].map(([depth, list]) => (
          <details key={depth} open={depth === 0} className="px-5 py-3">
            <summary className="cursor-pointer text-[13.5px] font-medium text-ink">
              Depth {depth} <span className="font-normal text-muted">· {formatNumber(list.length)} channel(s)</span>
            </summary>
            <ul className="mt-2 divide-y divide-rule">
              {list.map((c) => (
                <li key={c.tgId} className="py-2">
                  <div className="flex flex-wrap items-center gap-2 text-[13.5px]">
                    <span className="font-medium break-words text-ink" dir="auto">
                      {c.title}
                    </span>
                    {c.username ? (
                      <a className="font-mono text-[12px] break-all text-muted hover:text-accent" href={`https://t.me/${c.username}`} target="_blank" rel="noreferrer">
                        @{c.username}
                      </a>
                    ) : null}
                    <ChannelStatus status={c.status} />
                  </div>
                  <p className="text-[12.5px] text-muted">
                    {formatNumber(c.stats.postsFetched)} read, {formatNumber(c.stats.postsAfterJev)} kept
                    {c.score === null ? '' : ` · channel score ${c.score.toFixed(2)}`}
                    {c.reason ? ` · ${c.reason}` : ''}
                  </p>
                </li>
              ))}
            </ul>
          </details>
        ))}
      </div>
    </Card>
  );
}
