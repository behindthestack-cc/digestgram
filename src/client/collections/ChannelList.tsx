// The channels of a collection, level by level, with what the walk decided about each.

import React from 'react';
import { Card, CardHeader, formatNumber } from '../ui';
import { countWords } from '../../shared/words';
import { ChannelStatus } from './ChannelStatus';
import type { ChannelRecord } from '../../shared/types';
import { walkCount, type WalkState } from '../../shared/walkCounts';

function postsWords(c: ChannelRecord, walk: WalkState, merged: boolean): string {
  const count = walkCount(c, walk);
  if (count === 'not read') return count;
  if (merged) return countWords(c.stats.postsFetched, 'post');
  const read = `${formatNumber(c.stats.postsFetched)} read`;
  if (count === 'counted') return `${read}, ${formatNumber(c.stats.postsAfterJev)} passed the walk's thresholds`;
  return `${read}; how many passed the walk's thresholds ${count === 'not counted' ? "wasn't counted" : "isn't counted yet"}`;
}

export function ChannelList({ channels, merged = false, walk }: { channels: ChannelRecord[]; merged?: boolean; walk: WalkState }) {
  const byDepth = new Map<number, ChannelRecord[]>();
  for (const c of channels) byDepth.set(c.depth, [...(byDepth.get(c.depth) ?? []), c]);
  return (
    <Card>
      <CardHeader
        title={`Channels by depth (${formatNumber(channels.length)})`}
        subtitle={merged ? 'The channels of the parts. Depth is the smallest at which a part reached one, and a channel counts as read if any part read it.' : "Depth 0 is the seed channels; depth 1 is what Telegram calls similar to them, and so on. A channel is expanded (its similar channels are asked for) when enough of its posts pass the walk's thresholds for the walk topic; if it isn't, the reason stands beside it. A selection has criteria and thresholds of its own, so it can keep other posts."}
      />
      {channels.length === 0 ? <p className="px-5 py-6 text-[13px] text-muted">{merged ? 'The parts reached no channel.' : 'The walk reached no channel.'}</p> : null}
      <div className="divide-y divide-rule">
        {[...byDepth].map(([depth, list]) => (
          <details key={depth} open={depth === 0} className="px-5 py-3">
            <summary className="cursor-pointer text-[13.5px] font-medium text-ink">
              Depth {depth} <span className="font-normal text-muted">· {countWords(list.length, 'channel')}</span>
            </summary>
            <ul className="mt-2 divide-y divide-rule">
              {list.map((c) => (
                <li key={c.tgId} className="py-2">
                  <div className="flex flex-wrap items-center gap-2 text-[13.5px]">
                    <span className="max-w-full min-w-0 font-medium break-words text-ink" dir="auto">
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
                    {postsWords(c, walk, merged)}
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
