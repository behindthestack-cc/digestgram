// How the sizes of the three choices come about: the kept posts fall into three groups, and each choice takes some (#160).

import React from 'react';
import { cx, formatNumber } from '../ui';
import { isIn, type CombineOperation, type SideState } from '../../shared/combine';
import type { CombinePreview } from '../../shared/combinePreview';

export function SizesPicture({ overlap, names, operation }: { overlap: CombinePreview['overlap']; names: [string, string]; operation: CombineOperation | null }) {
  const rows: { words: string; n: number; a: SideState; b: SideState }[] = [
    { words: `Only “${names[0]}” kept`, n: overlap.onlyFirst, a: 'kept', b: 'left_out' },
    { words: 'Both kept', n: overlap.both, a: 'kept', b: 'kept' },
    { words: `Only “${names[1]}” kept`, n: overlap.onlySecond, a: 'left_out', b: 'kept' },
  ];
  const most = Math.max(1, ...rows.map((r) => r.n));
  return (
    <div className="space-y-2.5 border-t border-rule px-5 py-4">
      <p className="text-[12.5px] text-muted">How the numbers come about: every post that one of the two kept is in one of these rows.</p>
      {rows.map((r) => {
        const taken = operation !== null && isIn(operation, r.a, r.b);
        return (
          <div key={r.words}>
            <div className="flex items-baseline justify-between gap-3 text-[13px]">
              <span className="min-w-0 break-words text-ink">{r.words}</span>
              <span className="shrink-0 font-semibold text-ink tabular-nums">{formatNumber(r.n)}</span>
            </div>
            <div className="mt-1 h-3 rounded-sm bg-[#f3f0e9]">
              <div
                className={cx('h-3 rounded-sm', taken ? 'bg-accent' : 'border border-dashed border-muted')}
                style={{ width: `${r.n === 0 ? 0 : Math.max(2, (r.n / most) * 100)}%` }}
              />
            </div>
            {operation ? <p className={cx('mt-0.5 text-[12px]', taken ? 'font-medium text-ink' : 'text-muted')}>{taken ? '✓ in the new selection' : 'not in it'}</p> : null}
          </div>
        );
      })}
    </div>
  );
}
