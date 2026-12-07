import React from 'react';
import { Field, Select } from './ui';
import { LanguageSelect } from './LanguageSelect';
import { SETTINGS_INFO, windowOptionsFor } from './settingsCopy';
import { checkBriefLanguage } from '../shared/briefCheck';
import { BriefWarnings } from './BriefFields';
import type { ProjectBrief } from '../shared/types';

/**
 * The digest language select with the brief check's language rule beneath it: the warning story 22
 * asks for when the language is changed after the brief was written. The wizard's settings step and
 * the Project page both show it.
 */
export function DigestLanguageField({ language, brief, onChange }: { language: string; brief: ProjectBrief; onChange: (language: string) => void }) {
  return (
    <div className="space-y-2">
      <Field label="Digest language" info={SETTINGS_INFO.language}>
        <LanguageSelect value={language} onChange={onChange} />
      </Field>
      <BriefWarnings warnings={checkBriefLanguage(brief, language)} />
    </div>
  );
}

/**
 * The wizard's settings step: the digest language (prefilled from the interview summary) with
 * the brief check's language rule, and the lookback with the config default. The lookback is a
 * project setting and never an interview question.
 */
export function LanguageAndLookback({
  language,
  lookbackHours,
  defaultLookbackHours,
  brief,
  onLanguage,
  onLookback,
}: {
  language: string;
  lookbackHours: number;
  defaultLookbackHours: number;
  brief: ProjectBrief;
  onLanguage: (language: string) => void;
  onLookback: (hours: number) => void;
}) {
  const options = windowOptionsFor(lookbackHours);
  const defaultLabel = windowOptionsFor(defaultLookbackHours).find((o) => o.hours === defaultLookbackHours)?.label;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <DigestLanguageField language={language} brief={brief} onChange={onLanguage} />
      <Field label="Lookback window" info={SETTINGS_INFO.lookbackHours} hint={`Default: ${defaultLabel}`}>
        <Select value={lookbackHours} onChange={(e) => onLookback(Number(e.target.value))}>
          {options.map((o) => (
            <option key={o.hours} value={o.hours}>
              {o.label}
            </option>
          ))}
        </Select>
      </Field>
    </div>
  );
}
