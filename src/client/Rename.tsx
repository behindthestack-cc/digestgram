// A heading with its name, renamed in place: Enter saves, Escape leaves it as it was.

import React, { useEffect, useRef, useState } from 'react';
import { Pencil } from 'lucide-react';
import { Button, Input } from './ui';
import { MAX_NAME_LENGTH } from '../shared/names';

export function Rename({
  what,
  name,
  given,
  onSave,
}: {
  what: 'collection' | 'selection';
  /** As it is shown. */
  name: string;
  /** What the field starts with. */
  given: string;
  /** Rejects when it couldn't be saved. */
  onSave: (name: string) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(given);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);

  useEffect(() => {
    if (wasEditing.current && !editing) button.current?.focus();
    wasEditing.current = editing;
  }, [editing]);

  if (!editing) {
    return (
      <span className="inline-flex min-w-0 items-center gap-1.5">
        <h1 className="min-w-0 break-words" dir="auto">
          {name}
        </h1>
        <button
          ref={button}
          type="button"
          aria-label={`Rename ${what}`}
          title={`Rename ${what}`}
          onClick={() => {
            setValue(given);
            setError(null);
            setEditing(true);
          }}
          className="cursor-pointer rounded p-1 text-muted hover:text-accent focus-visible:ring-2 focus-visible:ring-accent"
        >
          <Pencil className="h-4 w-4" />
        </button>
      </span>
    );
  }

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave(value);
      setEditing(false);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={(e) => void save(e)} className="w-full space-y-1.5 text-sm font-normal tracking-normal">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          className="min-w-0 max-w-md flex-1"
          aria-label={`Name of the ${what}`}
          value={value}
          maxLength={MAX_NAME_LENGTH}
          dir="auto"
          autoFocus
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setEditing(false);
          }}
        />
        <Button size="sm" variant="primary" type="submit" loading={saving}>
          Save
        </Button>
        <Button size="sm" onClick={() => setEditing(false)}>
          Cancel
        </Button>
      </div>
      <p className="text-[12.5px] text-muted">Leave it empty for the name the app gives.</p>
      {error ? <p className="text-[12.5px] text-bad">{error}</p> : null}
    </form>
  );
}
