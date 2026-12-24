// The events of a run, as they were written.

import React, { useEffect, useRef } from 'react';
import { Card, cx } from '../ui';
import type { RunEvent } from '../../shared/types';

export function RunLog({ events }: { events: RunEvent[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [events]);
  return (
    <Card>
      <div ref={ref} className="thin-scroll max-h-[520px] overflow-y-auto p-4 font-mono text-[12px] leading-relaxed">
        {events.length === 0 ? (
          <p className="text-muted">No events yet.</p>
        ) : (
          events.map((ev) => (
            <div key={ev.id} className="flex gap-3 py-0.5">
              <span className="shrink-0 text-muted">{new Date(ev.ts).toLocaleTimeString('en-US')}</span>
              <span
                className={cx(
                  'shrink-0 uppercase',
                  ev.level === 'error' && 'text-bad',
                  ev.level === 'warn' && 'text-warn',
                  ev.level === 'success' && 'text-ok',
                  ev.level === 'info' && 'text-muted',
                )}
              >
                {ev.type}
              </span>
              <span className="min-w-0 break-words text-ink/90">{ev.message}</span>
            </div>
          ))
        )}
      </div>
    </Card>
  );
}
