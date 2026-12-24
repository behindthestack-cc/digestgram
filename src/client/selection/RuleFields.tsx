// The prefilter's rules, closed by default with one line that says what they do now.

import React, { useState } from 'react';
import { Card, Input, Textarea, cx } from '../ui';
import { Switch } from './Switch';
import { brokenPatterns } from '../../shared/adPatterns';
import { refusedPatterns, type PrefilterSettings, type RuleKey } from '../../shared/prefilterSettings';
import type { SettingOrigin } from '../../shared/selectionSettings';
import { rulesSummary } from './words';

export function RuleFields({
  rules,
  start,
  origins,
  notes,
  error,
  onChange,
  startOpen = false,
}: {
  rules: PrefilterSettings;
  /** The rules of the selection that is started from. */
  start: PrefilterSettings;
  origins: Record<RuleKey, SettingOrigin>;
  /** Where today's code can't do what the old selection's rules say. */
  notes: string[];
  /** What the server said about the patterns, such as one that takes too long. */
  error: string | null;
  onChange: (rules: PrefilterSettings) => void;
  /** Closed until the reader opens it. */
  startOpen?: boolean;
}) {
  const [open, setOpen] = useState(startOpen);
  const note = (key: RuleKey) =>
    origins[key] === 'reconstructed' ? 'reconstructed for the old selection' : origins[key] === 'unknown' ? 'old value unknown' : null;
  const set = <K extends RuleKey>(key: K, value: PrefilterSettings[K]) => onChange({ ...rules, [key]: value });
  const unknown = Object.values(origins).some((o) => o === 'unknown');
  const refused = refusedPatterns(rules, start).length > 0;

  return (
    <Card>
      <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary className="cursor-pointer px-5 py-3.5">
          <span className="text-[15px] font-semibold text-ink">Which posts are considered at all</span>
          <span className="mt-0.5 block text-[12.5px] leading-snug break-words text-muted">
            {rulesSummary(rules)}
            {unknown && !open ? '. These are the config’s rules: nobody recorded those of this selection.' : ''}
          </span>
          {refused && !open ? <span className="mt-0.5 block text-[12.5px] text-bad">An advert pattern is broken.</span> : null}
        </summary>
        {open ? <div className="space-y-5 border-t border-rule p-5">
          <p className="text-[12.5px] leading-snug text-muted">
            These rules run before Jev and cost nothing. Loosening one lets posts in, and Jev is asked only about those it hasn’t answered.
          </p>
          {unknown ? (
            <p className="text-[12.5px] text-warn">
              Nobody recorded the rules of this selection, so these are the config’s. They are only applied when you change one.
            </p>
          ) : null}
          {notes.map((n) => (
            <p key={n} className="text-[12.5px] text-warn">
              {n}
            </p>
          ))}
          <NumberRule
            label="Shortest text"
            help="Posts with fewer letters and digits than this are dropped; raise it to skip one-liners, lower it if your channels post short news."
            note={note('minTextLength')}
            value={rules.minTextLength}
            onChange={(v) => set('minTextLength', v)}
          />
          <Switch
            label="Drop posts that are only a link"
            help="Posts that hold a link and almost no words of their own; keep them if the links themselves matter to you."
            note={note('dropLinkOnly')}
            on={rules.dropLinkOnly}
            onChange={(on) => set('dropLinkOnly', on)}
          />
          <Switch
            label="Drop forwards"
            help="Posts forwarded from elsewhere; switch it on if you only want what channels write themselves."
            note={note('dropForwards')}
            on={rules.dropForwards}
            onChange={(on) => set('dropForwards', on)}
          />
          <NumberRule
            label="Fewest views"
            help="Posts seen fewer times than this are dropped, 0 keeps all; raise it to skip posts almost nobody read."
            note={note('minViews')}
            value={rules.minViews}
            onChange={(v) => set('minViews', v)}
          />
          <Switch
            label="Drop adverts"
            help="Posts that match one of the patterns below; switch it off to see what the patterns take out."
            note={note('dropAdPatterns')}
            on={rules.dropAdPatterns}
            onChange={(on) => set('dropAdPatterns', on)}
          />
          <Patterns value={rules.adPatterns} note={note('adPatterns')} refused={refused} error={error} onChange={(v) => set('adPatterns', v)} />
          <NumberRule
            label="Near-duplicate similarity"
            help="A post at least this similar to one already kept is dropped, from 0 to 1; raise it to keep more variants, lower it to drop rewrites."
            note={note('nearDuplicateThreshold')}
            value={rules.nearDuplicateThreshold}
            step={0.01}
            max={1}
            onChange={(v) => set('nearDuplicateThreshold', v)}
          />
          <Languages value={rules.languages} note={note('languages')} onChange={(v) => set('languages', v)} />
        </div> : null}
      </details>
    </Card>
  );
}

const labelLine = (label: string, note: string | null) => (
  <>
    <span className="text-[13.5px] font-medium text-ink">{label}</span>
    {note ? <span className="ml-2 text-[12px] text-warn">{note}</span> : null}
  </>
);

/** Keeps what was typed while it isn't a usable number, and reports only usable ones. */
function NumberRule({
  label,
  help,
  note,
  value,
  step = 1,
  max,
  onChange,
}: {
  label: string;
  help: string;
  note: string | null;
  value: number;
  step?: number;
  max?: number;
  onChange: (value: number) => void;
}) {
  const [typed, setTyped] = useState(String(value));
  const isUsable = (text: string) => text.trim() !== '' && Number(text) >= 0 && (max === undefined || Number(text) <= max);
  const usable = isUsable(typed);
  return (
    <label className="block">
      {labelLine(label, note)}
      <span className="block text-[12.5px] leading-snug text-muted">{help}</span>
      <Input
        // A fraction is typed as text: the browser would write it with the machine's decimal mark.
        type={step === 1 ? 'number' : 'text'}
        inputMode={step === 1 ? 'numeric' : 'decimal'}
        min={0}
        max={max}
        step={step === 1 ? 1 : undefined}
        value={typed}
        onChange={(e) => {
          const text = e.target.value.replace(',', '.');
          setTyped(text);
          if (isUsable(text)) onChange(Number(text));
        }}
        onBlur={() => setTyped(String(value))}
        className={cx('mt-2 w-32 tabular-nums', !usable && 'border-bad')}
      />
      {usable ? null : <span className="mt-1 block text-[12px] text-bad">A number {max === undefined ? 'from 0 up' : `from 0 to ${max}`}.</span>}
    </label>
  );
}

function Patterns({
  value,
  note,
  refused,
  error,
  onChange,
}: {
  value: string[];
  note: string | null;
  /** Whether a broken pattern stands in the way; one that the selection started from had already doesn't. */
  refused: boolean;
  error: string | null;
  onChange: (lines: string[]) => void;
}) {
  const broken = brokenPatterns(value);
  return (
    <div>
      <label className="block">
        {labelLine('Advert patterns', note)}
        <span className="block text-[12.5px] leading-snug text-muted">
          One regular expression per line, matched without regard to case; a post that matches any of them is dropped.
        </span>
        <Textarea
          dir="auto"
          spellCheck={false}
          className="mt-2 font-mono text-[12.5px]"
          value={value.join('\n')}
          onChange={(e) => onChange(e.target.value === '' ? [] : e.target.value.split('\n'))}
        />
      </label>
      {broken.map((b) => (
        <p key={b.line} className="mt-1 text-[12px] break-words text-bad">
          Line {b.line}: {b.error}
        </p>
      ))}
      {broken.length > 0 ? (
        <p className="mt-1 text-[12px] text-muted">
          {refused ? 'The counts below wait until this is fixed.' : 'It was broken before, and is skipped as it was then.'}
        </p>
      ) : error ? (
        <p className="mt-1 text-[12px] break-words text-bad">{error}</p>
      ) : null}
    </div>
  );
}

function Languages({ value, note, onChange }: { value: string[]; note: string | null; onChange: (codes: string[]) => void }) {
  const [typed, setTyped] = useState(value.join(', '));
  return (
    <label className="block">
      {labelLine('Languages', note)}
      <span className="block text-[12.5px] leading-snug text-muted">
        Keeps posts in the script of these codes. It looks at letters, not at the language: ru keeps Cyrillic, en keeps Latin, and a code such as
        fa or ar keeps posts in neither. Empty keeps everything.
      </span>
      <Input
        value={typed}
        placeholder="all"
        onChange={(e) => {
          setTyped(e.target.value);
          onChange(e.target.value.split(/[\s,]+/).filter(Boolean));
        }}
        className="mt-2"
      />
    </label>
  );
}
