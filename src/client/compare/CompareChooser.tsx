// Picks two selections of one collection to compare. Nothing to pick with fewer than two.

import React, { useState } from 'react';
import { Field, Select } from '../ui';
import { comparedName } from './words';

interface Choice {
  id: string;
  name: string | null;
  runId: string | null;
  createdAt: string;
}

export function CompareChooser({ selections }: { selections: Choice[] }) {
  const [first, setFirst] = useState<string | null>(null);
  const [second, setSecond] = useState<string | null>(null);
  if (selections.length < 2) return null;
  const a = first ?? selections[0]!.id;
  const b = second ?? selections[1]!.id;
  const pick = (value: string, set: (id: string) => void, label: string) => (
    <Field label={label}>
      <Select value={value} onChange={(e) => set(e.target.value)}>
        {selections.map((s) => (
          <option key={s.id} value={s.id}>
            {comparedName(s)}
          </option>
        ))}
      </Select>
    </Field>
  );
  return (
    <div className="border-t border-rule px-5 py-4">
      <p className="text-[13.5px] font-medium text-ink">Compare two selections</p>
      <p className="text-[12.5px] text-muted">Which posts are in both, which only in one, and what was asked differently.</p>
      <div className="mt-3 grid grid-cols-1 items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
        {pick(a, setFirst, 'First')}
        {pick(b, setSecond, 'Second')}
        <a
          href={`#/compare/${a}/${b}`}
          className="inline-flex items-center justify-center rounded-md bg-accent px-3.5 py-2 text-sm font-medium text-white hover:bg-[#9d3923]"
        >
          Compare
        </a>
      </div>
    </div>
  );
}
