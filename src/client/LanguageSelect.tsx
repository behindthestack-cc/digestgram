import React from 'react';
import { Select } from './ui';
import { LANGUAGES, LANGUAGE_CODES } from '../shared/languages';

/**
 * The digest language select of the wizard and the Project page: "auto" plus every language of the
 * shared language table. A stored value outside the table is shown as auto, because that is how
 * the writer runs it.
 */
export function LanguageSelect({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const shown = Object.hasOwn(LANGUAGES, value) ? value : 'auto';
  return (
    <Select value={shown} onChange={(e) => onChange(e.target.value)}>
      <option value="auto">auto</option>
      {LANGUAGE_CODES.map((code) => (
        <option key={code} value={code}>
          {LANGUAGES[code].label}
        </option>
      ))}
    </Select>
  );
}
