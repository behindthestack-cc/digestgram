// An on/off value with a sentence under it that says what it does.

import React from 'react';
import { cx } from '../ui';

export function Switch({
  label,
  help,
  note,
  on,
  onChange,
}: {
  label: string;
  help: string;
  note: string | null;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className="flex w-full cursor-pointer items-start gap-3 text-left">
      <span aria-hidden className={cx('mt-0.5 flex h-5 w-9 shrink-0 items-center rounded-full p-0.5', on ? 'justify-end bg-accent' : 'bg-[#cfcabd]')}>
        <span className="h-4 w-4 rounded-full bg-white" />
      </span>
      <span className="min-w-0">
        <span className="text-[13.5px] font-medium text-ink">{label}</span>
        {note ? <span className="ml-2 text-[12px] text-warn">{note}</span> : null}
        <span className="block text-[12.5px] leading-snug text-muted">{help}</span>
      </span>
    </button>
  );
}
