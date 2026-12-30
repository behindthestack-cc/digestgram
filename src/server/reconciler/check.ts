// What code makes of the reconciler's answer. It is untrusted: every number it names is checked
// against the findings it was given, every finding ends up in exactly one group, and a unified name
// is kept only for a value that findings have.

import { z } from 'zod';
import type { AnswerSection, UnifiedName } from '../../shared/answers.js';
import { UNCLEAR, type Column, type FieldValue } from '../../shared/questions.js';

/** Without the characters that turn round the direction of what is shown after them, such as the numbers of the findings. */
const text = z.string().transform((s) => s.replace(/[\u202a-\u202e\u2066-\u2069]/g, '').trim());

/** A number of a finding or group, also written as "#3". */
const reference = z.union([
  z.number(),
  z
    .string()
    .regex(/^\s*#?\s*\d{1,9}\s*$/)
    .transform((s) => Number(s.replace(/[^\d]/g, ''))),
]);
const references = z.array(reference).nullish().transform((r) => r ?? []);

/** What a model now and then ends a section with: no text and no findings, so nothing is lost when it is read as empty. */
const leftover = z.object({ text: z.null().optional(), findings: z.array(z.never()).nullish() });
const statement = z.preprocess((s) => (leftover.safeParse(s).success ? { text: '', findings: [] } : s), z.object({ text, findings: references }));

const sections = z
  .array(z.object({ title: text.default(''), statements: z.array(statement) }))
  .refine((s) => s.some((section) => section.statements.some((st) => st.text !== '')), 'there is no statement');
/** A group is the numbers of what it puts together, the one that says it best first: code takes its words. */
const grouped = z.array(references);
export const writeSchema = z.object({ sections });
export const groupSchema = z.object({ groups: grouped });
export const namesSchema = z.object({ names: z.array(z.object({ shownAs: text, values: references })) });
export const mergeSchema = groupSchema;
/** Per set of the request, the numbers of the findings that say the same as its first. */
export const checkSchema = z.object({ sets: z.array(z.object({ set: reference, same: references })) });

export interface Grouped {
  text: string;
  findings: number[];
}

/** The statements with only the numbers that may be named, and how many others each one named. */
export function checkSections(given: z.output<typeof sections>, allowed: ReadonlySet<number>): AnswerSection[] {
  return given.flatMap((section) => {
    const statements = section.statements
      .filter((s) => s.text !== '')
      .map((s) => {
        const named = [...new Set(s.findings)];
        const findings = named.filter((n) => allowed.has(n));
        return { text: s.text, findings, takenOut: named.length - findings.length };
      });
    return statements.length > 0 ? [{ title: section.title, statements }] : [];
  });
}

/**
 * Every one of `ids` in exactly one group. A number the model names twice stays where it was named
 * first, and one it leaves out is a group of its own.
 */
export function partition<G>(given: G[], ids: number[], membersOf: (g: G) => number[]): { group: G | null; members: number[] }[] {
  const left = new Set(ids);
  const made: { group: G | null; members: number[] }[] = [];
  for (const group of given) {
    const members = membersOf(group).filter((n) => left.delete(n));
    if (members.length > 0) made.push({ group, members });
  }
  return [...made, ...[...left].map((n) => ({ group: null, members: [n] }))];
}

const fold = (s: string) => s.trim().toLowerCase();

/**
 * The names that can be used: only values that findings have, each shown as one form, and only where
 * two of them belong together. A form that others are shown as is not itself shown as another.
 */
export function checkNames(given: { column: string; shownAs: string; values: string[] }[], columns: Column[], findings: { values: FieldValue[] }[]): UnifiedName[] {
  return columns.flatMap((column, at) => {
    if (column.type !== 'text') return [];
    const had = new Set(findings.map((f) => f.values[at]?.value ?? '').filter((v) => v !== '' && v !== UNCLEAR));
    const shownAs = new Map<string, string>();
    const forms = new Set<string>();
    for (const name of given) {
      const values = new Set(name.values.filter((v) => had.has(v)));
      if (fold(column.name) !== fold(name.column) || name.shownAs === '') continue;
      if (new Set([...values, ...(had.has(name.shownAs) ? [name.shownAs] : [])]).size < 2) continue;
      const form = shownAs.get(name.shownAs) ?? name.shownAs;
      for (const value of values) if (value !== form && !forms.has(value) && !shownAs.has(value)) shownAs.set(value, form);
      forms.add(form);
    }
    return [...shownAs].map(([value, form]) => ({ column: column.name, value, shownAs: form }));
  });
}
