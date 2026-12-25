import React from 'react';
import { Button, formatNumber } from '../ui';

export function GroupRow({ title, count, note, open, onOpen }: { title: string; count: number; note?: string; open: boolean; onOpen: () => void }) {
  return (
    <div className="flex items-start justify-between gap-3 py-2.5">
      <div className="min-w-0">
        <p className="text-[13.5px] text-ink">
          <span className="font-semibold">{formatNumber(count)}</span> · {title}
        </p>
        {note && count > 0 ? <p className="text-[12.5px] text-muted">{note}</p> : null}
      </div>
      {count > 0 ? (
        <Button size="sm" aria-pressed={open} onClick={onOpen}>
          {open ? 'Shown below' : 'Show'}
        </Button>
      ) : null}
    </div>
  );
}
