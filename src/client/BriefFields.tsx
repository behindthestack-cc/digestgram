import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Plus, X, Trash2 } from 'lucide-react';
import { isAboutRuleWording } from '../shared/briefCheck';
import { Button, GrowingTextarea, Input, SectionTitle } from './ui';

/** Move the item at `index` by `by` places; out-of-range moves leave the list as it is. */
function move<T>(list: T[], index: number, by: -1 | 1): T[] {
  const to = index + by;
  if (to < 0 || to >= list.length) return list;
  const next = [...list];
  [next[index], next[to]] = [next[to]!, next[index]!];
  return next;
}

/** An editable list of single-line texts; `reorder` adds up/down buttons. */
export function TextList({
  title,
  noun,
  items,
  onChange,
  reorder,
}: {
  title: string;
  noun: string;
  items: string[];
  onChange: (items: string[]) => void;
  reorder?: boolean;
}) {
  return (
    <div>
      <SectionTitle>{title}</SectionTitle>
      <ol className="space-y-1.5">
        {items.map((item, i) => (
          // On a phone the buttons stand below the text, which would otherwise be a narrow column.
          <li key={i} className="flex flex-wrap items-center justify-end gap-1.5 sm:flex-nowrap">
            <div className="flex w-full min-w-0 items-center gap-1.5 sm:w-auto sm:flex-1">
              {reorder ? <span className="w-5 text-right text-[12.5px] text-muted">{i + 1}.</span> : null}
              <GrowingTextarea
                aria-label={`${noun} ${i + 1}`}
                dir="auto"
                value={item}
                onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value.replace(/\n/g, ' ') : x)))}
                // One item is one line of text; a long one only takes more than one line to show.
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.preventDefault();
                }}
              />
            </div>
            {reorder ? (
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Move ${noun} up`}
                  disabled={i === 0}
                  onClick={() => onChange(move(items, i, -1))}
                  icon={<ArrowUp className="h-3.5 w-3.5" />}
                />
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Move ${noun} down`}
                  disabled={i === items.length - 1}
                  onClick={() => onChange(move(items, i, 1))}
                  icon={<ArrowDown className="h-3.5 w-3.5" />}
                />
              </>
            ) : null}
            <Button
              size="sm"
              variant="ghost"
              aria-label={`Remove ${noun}`}
              onClick={() => onChange(items.filter((_, j) => j !== i))}
              icon={<Trash2 className="h-3.5 w-3.5" />}
            />
          </li>
        ))}
      </ol>
      <Button size="sm" variant="ghost" onClick={() => onChange([...items, ''])} icon={<Plus className="h-3.5 w-3.5" />}>
        Add {noun}
      </Button>
    </div>
  );
}

export function Chips({ items, onChange }: { items: string[]; onChange: (items: string[]) => void }) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const word = draft.trim();
    if (word && !items.includes(word)) onChange([...items, word]);
    setDraft('');
  };
  return (
    <div>
      <SectionTitle>Keywords</SectionTitle>
      <div className="mb-2 flex flex-wrap gap-1.5">
        {items.map((k) => (
          <span key={k} className="inline-flex items-center gap-1 rounded border border-rule bg-[#f7f5ef] px-2 py-1 text-[12.5px] text-ink">
            <span>{k}</span>
            <button
              type="button"
              aria-label={`Remove keyword ${k}`}
              className="cursor-pointer text-muted hover:text-accent"
              onClick={() => onChange(items.filter((x) => x !== k))}
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
      </div>
      <div className="flex gap-1.5">
        <Input
          aria-label="New keyword"
          placeholder="Add a keyword"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add();
            }
          }}
        />
        <Button size="sm" variant="ghost" onClick={add} icon={<Plus className="h-3.5 w-3.5" />}>
          Add keyword
        </Button>
      </div>
    </div>
  );
}

/**
 * The brief check's warnings, live: the one display for the Project page editor, the wizard (summary
 * and settings step) and a new selection. Several about how filter rules begin are one, with a count.
 */
export function BriefWarnings({ warnings }: { warnings: string[] }) {
  const ruleWording = warnings.filter(isAboutRuleWording);
  const folded = ruleWording.length > 1;
  return (
    <div data-brief-warnings="" aria-live="polite" className="space-y-1 text-[13px] text-warn">
      <WarningList warnings={folded ? warnings.filter((w) => !isAboutRuleWording(w)) : warnings} />
      {folded ? (
        <details>
          <summary className="cursor-pointer">
            {ruleWording.length} filter rules don’t start with the usual words, such as “Drop posts that …”
          </summary>
          <WarningList warnings={ruleWording} />
        </details>
      ) : null}
    </div>
  );
}

function WarningList({ warnings }: { warnings: string[] }) {
  if (warnings.length === 0) return null;
  return (
    <ul className="list-disc pl-4">
      {warnings.map((w) => (
        <li key={w}>{w}</li>
      ))}
    </ul>
  );
}
