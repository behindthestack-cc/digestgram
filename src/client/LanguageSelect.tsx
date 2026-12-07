import React from 'react';
import { Select } from './ui';
import { LANGUAGES, LANGUAGE_CODES, isLanguageCode } from '../shared/languages';

/**
 * The digest language select of the wizard and the Project page: "auto" plus every language of the
 * shared language table. A stored value outside the table (such as "ja") is kept as an extra
 * option of its own, because the writer is told to write in exactly that.
 */
export function LanguageSelect({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const shown = value.trim() === '' ? 'auto' : value;
  return (
    <Select value={shown} onChange={(e) => onChange(e.target.value)}>
      <option value="auto">auto</option>
      {LANGUAGE_CODES.map((code) => (
        <option key={code} value={code}>
          {LANGUAGES[code].label}
        </option>
      ))}
      {shown !== 'auto' && !isLanguageCode(shown) && <option value={shown}>{shown}</option>}
    </Select>
  );
}
