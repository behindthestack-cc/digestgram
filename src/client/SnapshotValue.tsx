// A value from a snapshot, always with where it came from: recorded ones stand plain.

import React from 'react';
import type { Value } from '../server/snapshot';
import { reconstructedWords } from '../shared/snapshotWords';

export function SnapshotValue<T>({ value, format }: { value: Value<T>; format?: (v: T) => React.ReactNode }) {
  if (value.origin === 'unknown') return <span className="text-muted italic">unknown</span>;
  const given = value.origin === 'recorded' ? value.recorded : value.reconstructed;
  const shown = format ? format(given) : String(given);
  if (value.origin === 'recorded') return <>{shown}</>;
  return (
    <>
      {shown} <span className="text-[12px] text-warn">{reconstructedWords(value.from)}</span>
    </>
  );
}

/** A list of texts, one to a line; "none" for an empty one. */
export const textList = (items: string[]): React.ReactNode =>
  items.length === 0 ? (
    <span className="text-muted">none</span>
  ) : (
    <ul className="list-disc px-4">
      {items.map((item, i) => (
        <li key={i} dir="auto">
          {item}
        </li>
      ))}
    </ul>
  );

export const yesNo = (v: boolean): string => (v ? 'yes' : 'no');

/** A labelled value with a short explanation. */
export function Fact({ label, help, children }: { label: string; help?: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11.5px] font-medium tracking-wide text-muted uppercase">{label}</dt>
      <dd className="mt-0.5 text-[13.5px] break-words text-ink">{children}</dd>
      {help ? <dd className="mt-0.5 text-[12px] leading-snug text-muted">{help}</dd> : null}
    </div>
  );
}
