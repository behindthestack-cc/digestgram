// The columns of a question's table: what every finding should say besides its quote.

import React, { useEffect, useRef } from 'react';
import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react';
import { Button, Field, GrowingTextarea, Input, Select, Textarea } from '../ui';
import { columnProblems } from '../../shared/columnCheck';
import { MAX_COLUMNS, MAX_COLUMN_DESCRIPTION, MAX_COLUMN_NAME, UNCLEAR, type Column } from '../../shared/questions';

/** A column as it is typed: the values of a list stand one per line. `id` keeps its place in the page while it moves. */
export interface ColumnDraft {
  id: number;
  name: string;
  description: string;
  type: Column['type'];
  values: string;
}

let lastId = 0;
export const newColumn = ({ name = '', description = '', type = 'text', values = '' }: Partial<Omit<ColumnDraft, 'id'>> = {}): ColumnDraft => ({
  id: ++lastId,
  name,
  description,
  type,
  values,
});

export const columnOf = ({ name, description, type, values }: ColumnDraft): Column => ({
  name,
  description,
  type,
  values: type === 'list' ? values.split('\n').map((v) => v.trim()).filter(Boolean) : [],
});

/** A column that has nothing typed yet gets no complaint. */
const untouched = (c: ColumnDraft) => !c.name && !c.description && !c.values && c.type === 'text';

function moved<T>(list: T[], from: number, to: number): T[] {
  const copy = [...list];
  copy.splice(to, 0, ...copy.splice(from, 1));
  return copy;
}

export function ColumnEditor({
  columns,
  onChange,
  showAll = false,
}: {
  columns: ColumnDraft[];
  onChange: (columns: ColumnDraft[]) => void;
  /** Also say what is wrong with a column that is still empty, once the question was sent. */
  showAll?: boolean;
}) {
  const set = (i: number, patch: Partial<ColumnDraft>) => onChange(columns.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const problems = columnProblems(columns.map(columnOf));

  // A keyboard goes on where it was: at the new column's name, or beside the column that was removed.
  const box = useRef<HTMLDivElement>(null);
  const goTo = useRef<string | null>(null);
  useEffect(() => {
    if (goTo.current) box.current?.querySelector<HTMLElement>(goTo.current)?.focus();
    goTo.current = null;
  }, [columns]);
  const add = () => {
    const column = newColumn();
    goTo.current = `[data-column="${column.id}"] input`;
    onChange([...columns, column]);
  };
  const remove = (i: number) => {
    const beside = columns[i + 1] ?? columns[i - 1];
    goTo.current = beside ? `[data-column="${beside.id}"] [data-remove]` : '[data-add]';
    onChange(columns.filter((_, j) => j !== i));
  };

  return (
    <div ref={box} className="space-y-3">
      {columns.map((column, i) => {
        const problem = showAll || !untouched(column) ? problems[i] : null;
        return (
          <fieldset
            key={column.id}
            data-column={column.id}
            aria-label={`Column ${i + 1}`}
            aria-describedby={problem ? `column-${column.id}-problem` : undefined}
            className="space-y-3 rounded-md border border-rule p-3"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-[12px] font-semibold tracking-wide text-muted uppercase">Column {i + 1}</p>
              <div className="flex gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Move column ${i + 1} up`}
                  aria-disabled={i === 0}
                  className={i === 0 ? 'opacity-30' : ''}
                  onClick={() => i > 0 && onChange(moved(columns, i, i - 1))}
                  icon={<ArrowUp className="h-4 w-4" />}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Move column ${i + 1} down`}
                  aria-disabled={i === columns.length - 1}
                  className={i === columns.length - 1 ? 'opacity-30' : ''}
                  onClick={() => i < columns.length - 1 && onChange(moved(columns, i, i + 1))}
                  icon={<ArrowDown className="h-4 w-4" />}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Remove column ${i + 1}`}
                  data-remove
                  onClick={() => remove(i)}
                  icon={<X className="h-4 w-4" />}
                />
              </div>
            </div>
            <Field label="Name">
              <Input dir="auto" value={column.name} maxLength={MAX_COLUMN_NAME} placeholder="Side" onChange={(e) => set(i, { name: e.target.value })} />
            </Field>
            <Field label="What belongs in it">
              <GrowingTextarea
                dir="auto"
                value={column.description}
                maxLength={MAX_COLUMN_DESCRIPTION}
                placeholder="Whether the statement is for the plan or against it."
                onChange={(e) => set(i, { description: e.target.value })}
              />
            </Field>
            <Field
              label="Kind of value"
              // Only where the column asks for it: said of every column, it would be noise.
              hint={column.type === 'text' && /\bunclear\b/i.test(column.description) ? `Free text shows “${UNCLEAR}” as empty. If it is an answer of its own, choose a fixed list.` : undefined}
            >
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
            {problem ? (
              <p id={`column-${column.id}-problem`} role="alert" className="text-[12.5px] text-bad">
                {problem}
              </p>
            ) : null}
          </fieldset>
        );
      })}
      {columns.length < MAX_COLUMNS ? (
        <Button type="button" size="sm" data-add onClick={add} icon={<Plus className="h-3.5 w-3.5" />}>
          Add column
        </Button>
      ) : null}
    </div>
  );
}
