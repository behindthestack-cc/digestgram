// The classifier model of a new selection: the decision models the endpoint has.

import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { Card, CardHeader, Field, Select } from '../ui';

export function ModelSelect({ value, models, onChange }: { value: string; models: { id: string; name: string }[] | null; onChange: (model: string) => void }) {
  const listed = models ?? [];
  return (
    <Field
      label="Model"
      hint={
        models === null || models.length === 0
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
  const [models, setModels] = useState<{ id: string; name: string }[] | null>(null);
  useEffect(() => {
    api.models().then(
      (r) => setModels(r.decisions),
      () => setModels(null),
    );
  }, []);
  return (
    <Card>
      <CardHeader title="Model" />
      <div className="p-5">
        <ModelSelect value={value} models={models} onChange={onChange} />
      </div>
    </Card>
  );
}
