import React from 'react';
import { Pill } from '../ui';
import type { ChannelRecord } from '../../shared/types';

export function ChannelStatus({ status }: { status: ChannelRecord['status'] }) {
  const map: Record<ChannelRecord['status'], { tone: 'neutral' | 'ok' | 'warn' | 'bad' | 'accent'; label: string }> = {
    queued: { tone: 'neutral', label: 'queued' },
    joined: { tone: 'neutral', label: 'joined' },
    fetched: { tone: 'neutral', label: 'read' },
    expanded: { tone: 'ok', label: 'expanded' },
    gated_out: { tone: 'warn', label: 'gated out' },
    failed: { tone: 'bad', label: 'failed' },
    skipped: { tone: 'neutral', label: 'skipped' },
  };
  const item = map[status] ?? { tone: 'neutral' as const, label: status };
  return <Pill tone={item.tone}>{item.label}</Pill>;
}
