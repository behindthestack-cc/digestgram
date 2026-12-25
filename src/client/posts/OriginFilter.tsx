import React from 'react';
import { Field, Select, formatNumber } from '../ui';
import { NO_ORIGIN, type OriginCount } from '../../shared/origin';

/** A name between marks that keep its direction from reordering what stands beside it; an option takes no markup. */
const isolated = (name: string): string => `\u2068${name}\u2069`;

/** The filter by origin (#162), with what each choice would give. */
export function OriginFilter({ value, counts, onChange }: { value: string | undefined; counts: OriginCount[]; onChange: (next: string | undefined) => void }) {
  return (
    <Field label="Origin" hint="A post of several origins counts under each, so these add up to more than the whole.">
      <Select value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)}>
        <option value="">all origins</option>
        {counts.map((o) => (
          <option key={o.value} value={o.value}>
            {o.value === NO_ORIGIN ? NO_ORIGIN : isolated(o.name)} ({formatNumber(o.count)})
          </option>
        ))}
      </Select>
    </Field>
  );
}
