// The words for the values of a selection's snapshot, by their keys, for the pages that show them.

import React from 'react';
import { breakableId } from './ui';
import { textList } from './SnapshotValue';
import { SELECTION_FIELDS, type SnapshotField } from '../shared/snapshotWords';

interface FieldWords {
  label: string;
  help?: string;
  format?: (v: any) => React.ReactNode;
}

/** The text of a field as the pages show it: a list one to a line, a model's name breakable. */
export function shownFormat({ format, model }: Pick<SnapshotField, 'format' | 'model'>) {
  return (v: any): React.ReactNode => {
    const shown = format ? format(v) : String(v);
    if (Array.isArray(shown)) return textList(shown);
    return model && v ? breakableId(shown) : shown;
  };
}

export const SNAPSHOT_FIELDS: Record<string, FieldWords> = Object.fromEntries(
  Object.entries(SELECTION_FIELDS).map(([key, field]) => [
    key,
    { label: field.label, help: field.help, format: shownFormat({ ...field, model: key === 'jev.model' ? true : undefined }) },
  ]),
);
SNAPSHOT_FIELDS['criteria.topicStatement']!.format = (v) => <span dir="auto">{v}</span>;

/** A value that a later version adds and this table doesn't know yet is shown under its key. */
export const fieldWords = (key: string): FieldWords => SNAPSHOT_FIELDS[key] ?? { label: key, format: (v) => JSON.stringify(v) };
