// The classifier model of a new selection: the decision models the endpoint has.

import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { Field, Select } from '../ui';

/** The endpoint's list; `loading` until it is there, null when it can't be had. */
type Models = { id: string; name: string }[] | 'loading' | null;

export function ModelSelect({ value, models, onChange }: { value: string; models: Models; onChange: (model: string) => void }) {
  const listed = models === 'loading' || models === null ? [] : models;
  return (
    <Field
      label="Model"
      hint={
        models !== 'loading' && listed.length === 0
          ? 'The list of models couldn’t be loaded, so only this one can be chosen.'
          : 'The model that answers about each post. Another one answers differently, so it asks again.'
      }
    >
      <Select value={value} onChange={(e) => onChange(e.target.value)}>
        {listed.some((m) => m.id === value) ? null : <option value={value}>{value}</option>}
        {listed.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
          </option>
        ))}
      </Select>
    </Field>
  );
}

export function ModelField({ value, onChange }: { value: string; onChange: (model: string) => void }) {
  const [models, setModels] = useState<Models>('loading');
  useEffect(() => {
    api.models().then(
      (r) => setModels(r.decisions),
      () => setModels(null),
    );
  }, []);
  return (
    <details className="border-t border-rule pt-3">
      <summary className="cursor-pointer text-[13px] font-medium break-words text-accent">Model: {value}</summary>
      <div className="mt-3">
        <ModelSelect value={value} models={models} onChange={onChange} />
      </div>
    </details>
  );
}
