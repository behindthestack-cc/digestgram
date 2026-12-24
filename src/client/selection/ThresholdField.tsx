// One threshold: a slider for feeling it out and a number field for an exact value.

import React, { useEffect, useId, useState } from 'react';
import { Input, cx } from '../ui';
import { thresholdWords } from '../../shared/selectionSettings';

export function ThresholdField({
  label,
  help,
  note,
  value,
  onChange,
}: {
  label: string;
  help: string;
  /** Where the value comes from, when that is worth saying. */
  note?: React.ReactNode;
  value: number;
  onChange: (value: number) => void;
}) {
  const id = useId();
  const [typed, setTyped] = useState(thresholdWords(value));
  useEffect(() => {
    setTyped((current) => (Number(current) === value && current !== '' ? current : thresholdWords(value)));
  }, [value]);
  const usable = (text: string) => text.trim() !== '' && Number(text) >= 0 && Number(text) <= 1;

  return (
    <div>
      <label htmlFor={id} className="text-[13.5px] font-medium text-ink">
        {label}
      </label>
      {note ? <span className="ml-2 text-[12px] text-warn">{note}</span> : null}
      <p className="text-[12.5px] leading-snug text-muted">{help}</p>
      <div className="mt-2 flex items-center gap-3">
        <input
          type="range"
          aria-label={`${label} slider`}
          min={0}
          max={1}
          step={0.01}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="min-w-0 flex-1 cursor-pointer accent-accent"
        />
        <div className="w-24 shrink-0">
          <Input
            id={id}
            // Not type="number": the browser would write 0,30 where the texts say 0.30.
            type="text"
            inputMode="decimal"
            value={typed}
            onChange={(e) => {
              const text = e.target.value.replace(',', '.');
              setTyped(text);
              if (usable(text)) onChange(Number(text));
            }}
            onBlur={() => setTyped(thresholdWords(value))}
            className={cx('tabular-nums', !usable(typed) && 'border-bad')}
          />
        </div>
      </div>
      {usable(typed) ? null : <p className="mt-1 text-[12px] text-bad">A number from 0 to 1.</p>}
    </div>
  );
}
