// What code makes of the reconciler's answer. It is untrusted: every number it names is checked
// against the findings it was given, every finding ends up in exactly one group, and a unified name
// is kept only for a value that findings have.

import { z } from 'zod';
import type { AnswerSection, UnifiedName } from '../../shared/answers.js';
import type { Column } from '../../shared/questions.js';

const text = z.string().transform((s) => s.trim());

/** A number of a finding or group, also written as "#3". */
const reference = z.union([
  z.number(),
  z
    .string()
    .regex(/^\s*#?\s*\d{1,9}\s*$/)
    .transform((s) => Number(s.replace(/[^\d]/g, ''))),
]);
const references = z.array(reference).nullish().transform((r) => r ?? []);

const sections = z
  .array(z.object({ title: text.default(''), statements: z.array(z.object({ text, findings: references })) }))
  .refine((s) => s.some((section) => section.statements.some((st) => st.text !== '')), 'there is no statement');
const groups = z.array(z.object({ text: text.default(''), findings: references })).nullish().transform((g) => g ?? []);
const names = z
  .array(z.object({ column: text, shownAs: text, values: z.array(z.string()) }))
  .nullish()
  .transform((n) => n ?? []);

export const answerSchema = z.object({ sections, groups, names });
export const writeSchema = z.object({ sections });
export const groupSchema = z.object({ groups: z.array(z.object({ text: text.default(''), findings: references })) });
export const namesSchema = z.object({ names: z.array(z.object({ column: text, shownAs: text, values: z.array(z.string()) })) });
export const mergeSchema = z.object({ groups: z.array(z.object({ text: text.default(''), groups: references })) });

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

/** `values` holds, for each column, the values that the findings have. A value is shown as one form only. */
export function checkNames(given: z.output<typeof names>, columns: Column[], values: ReadonlySet<string>[]): UnifiedName[] {
  const made = new Map<string, UnifiedName>();
  for (const name of given) {
    const at = columns.findIndex((c) => c.type === 'text' && fold(c.name) === fold(name.column));
    if (at < 0 || name.shownAs === '') continue;
    for (const value of name.values) {
      const key = JSON.stringify([at, value]);
      if (value !== name.shownAs && values[at]!.has(value) && !made.has(key)) {
        made.set(key, { column: columns[at]!.name, value, shownAs: name.shownAs });
      }
    }
  }
  return [...made.values()];
}
