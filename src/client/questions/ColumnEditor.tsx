// The columns of a question's table: what every finding should say besides its quote.

import React from 'react';
import { Plus, X } from 'lucide-react';
import { Button, Field, Input, Select, Textarea } from '../ui';
import { MAX_COLUMNS, MAX_COLUMN_DESCRIPTION, MAX_COLUMN_NAME, UNCLEAR, type Column } from '../../shared/questions';

/** A column as it is typed: the values of a list stand one per line. */
export interface ColumnDraft {
  name: string;
  description: string;
  type: Column['type'];
  values: string;
}

export const columnOf = ({ name, description, type, values }: ColumnDraft): Column => ({
  name,
  description,
  type,
  values: type === 'list' ? values.split('\n').map((v) => v.trim()).filter(Boolean) : [],
});

const EMPTY: ColumnDraft = { name: '', description: '', type: 'text', values: '' };

export function ColumnEditor({ columns, onChange }: { columns: ColumnDraft[]; onChange: (columns: ColumnDraft[]) => void }) {
  const set = (i: number, patch: Partial<ColumnDraft>) => onChange(columns.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  return (
    <div className="space-y-3">
      {columns.map((column, i) => (
        <fieldset key={i} className="space-y-3 rounded-md border border-rule p-3">
          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <Field label="Column name">
                <Input dir="auto" value={column.name} maxLength={MAX_COLUMN_NAME} placeholder="Side" onChange={(e) => set(i, { name: e.target.value })} />
              </Field>
            </div>
            <Button
              type="button"
              variant="ghost"
              aria-label={`Remove column ${i + 1}`}
              onClick={() => onChange(columns.filter((_, j) => j !== i))}
              icon={<X className="h-4 w-4" />}
            />
          </div>
          <Field label="What belongs in it">
            <Input
              dir="auto"
              value={column.description}
              maxLength={MAX_COLUMN_DESCRIPTION}
              placeholder="Whether the statement is for the plan or against it."
              onChange={(e) => set(i, { description: e.target.value })}
            />
          </Field>
          <Field label="Kind of value">
            <Select value={column.type} onChange={(e) => set(i, { type: e.target.value as Column['type'] })}>
              <option value="text">Free text</option>
              <option value="list">One of a fixed list</option>
            </Select>
          </Field>
          {column.type === 'list' ? (
            <Field label="Values, one per line" hint={`“${UNCLEAR}” is always there too, for posts that don’t say.`}>
              <Textarea dir="auto" value={column.values} placeholder={'for\nagainst'} onChange={(e) => set(i, { values: e.target.value })} />
            </Field>
          ) : null}
        </fieldset>
      ))}
      {columns.length < MAX_COLUMNS ? (
        <Button type="button" size="sm" onClick={() => onChange([...columns, EMPTY])} icon={<Plus className="h-3.5 w-3.5" />}>
          Add column
        </Button>
      ) : null}
    </div>
  );
}
