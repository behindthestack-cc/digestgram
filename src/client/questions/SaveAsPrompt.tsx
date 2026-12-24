// “Save as a prompt”: a name, and the answer at the field where the name is taken.

import React, { useState } from 'react';
import { Bookmark } from 'lucide-react';
import { api } from '../api';
import { Button, Field, Input } from '../ui';
import { MAX_PROMPT_NAME, type PromptEntry } from '../../shared/prompts';
import type { QuestionBody } from '../../shared/questionForm';

/** What is saved: the form's values, the values of an analysis, or a copy of a prompt. */
export type ToSave = { values: QuestionBody } | { fromAnalysis: string } | { copyOf: string };

export function SaveAsPrompt({
  what,
  onSaved,
  label = 'Save as a prompt',
  initialName = '',
}: {
  what: () => ToSave;
  onSaved?: (prompt: PromptEntry) => void;
  label?: string;
  initialName?: string;
}) {
  const [name, setName] = useState<string | null>(null);
  const [saved, setSaved] = useState<PromptEntry | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (busy) return; // Enter pressed twice.
    setBusy(true);
    setError(null);
    try {
      const { prompt } = await api.savePrompt({ name: name ?? '', ...what() });
      setName(null);
      setSaved(prompt);
      onSaved?.(prompt);
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  };

  if (name === null) {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button
          type="button"
          size="sm"
          icon={<Bookmark className="h-3.5 w-3.5" />}
          onClick={() => {
            setSaved(null);
            setError(null);
            setName(initialName);
          }}
        >
          {label}
        </Button>
        {saved ? (
          <p role="status" className="text-[12.5px] break-words text-muted [overflow-wrap:anywhere]">
            Saved as{' '}
            <a className="text-accent underline" href={`#/prompts/${saved.id}`}>
              <bdi>{saved.name}</bdi>
            </a>
            .
          </p>
        ) : null}
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <Field label="Name of the prompt">
        <Input
          autoFocus
          dir="auto"
          value={name}
          maxLength={MAX_PROMPT_NAME}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            void save();
          }}
        />
      </Field>
      {error ? (
        <p role="alert" className="text-[12.5px] text-bad">
          {error}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button type="button" size="sm" variant="primary" loading={busy} onClick={() => void save()}>
          Save
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setName(null)}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
