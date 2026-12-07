import React, { useState } from 'react';
import { Play } from 'lucide-react';
import { Button, Select } from './ui';
import { WINDOW_OPTIONS } from './settingsCopy';

/**
 * "Run now" with a window select, prefilled with the project's lookback. The chosen window
 * is for this one run; it never changes the project.
 */
export function RunNow({
  lookbackHours,
  onStart,
  loading,
  disabled,
  running,
}: {
  lookbackHours: number;
  onStart: (lookbackHours: number) => void;
  loading?: boolean;
  disabled?: boolean;
  running?: boolean;
}) {
  const [hours, setHours] = useState(lookbackHours);
  const options = WINDOW_OPTIONS.some((o) => o.hours === lookbackHours)
    ? WINDOW_OPTIONS
    : [...WINDOW_OPTIONS, { hours: lookbackHours, label: `${lookbackHours} hours` }];
  return (
    <div className="flex items-center gap-2">
      <Select aria-label="Window for this run" value={hours} onChange={(e) => setHours(Number(e.target.value))} className="w-32">
        {options.map((o) => (
          <option key={o.hours} value={o.hours}>
            {o.label}
          </option>
        ))}
      </Select>
      <Button
        variant="primary"
        onClick={() => onStart(hours)}
        loading={loading}
        disabled={disabled || running}
        icon={<Play className="h-4 w-4" />}
      >
        {running ? 'Run in progress' : 'Run now'}
      </Button>
    </div>
  );
}
