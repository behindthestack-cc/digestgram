// The reconciler (#106): from a question, its columns and the findings that may be used to a written
// answer that code has checked. It knows no run, page or database, so that writing again, completing
// and following up use it too (#108, #109, #113).

import type { z } from 'zod';
import type { ChatOptions } from '../llm.js';
import { repairFor } from '../structuredChat.js';
import { paidUsage, type Usage } from '../usage.js';
import { errorMessage } from '../util.js';
import { chatJsonWithWriterLimit } from '../writerLimit.js';
import type { Answer, AnswerSection, UnifiedName } from '../../shared/answers.js';
import { answerSchema, checkNames, checkSections, groupSchema, mergeSchema, namesSchema, partition, writeSchema, type Grouped } from './check.js';
import type { Asking } from './prompt.js';
import { alone, firstRequests, lastRequest, mergeRequests, type Evidence, type Material, type Request } from './requests.js';
import { sourcesOf } from './sources.js';

export type { Evidence };

export type ReconcilerSettings = Material['settings'] & {
  model: string;
  temperature: number;
  reasoningEffort: ChatOptions['reasoningEffort'];
  /** How many requests are on their way at once. */
  concurrency: number;
};

export interface ReconcileHooks {
  charge(usage: Usage): void;
  cancelled(): boolean;
}

export type ReconcileResult = { ok: true; answer: Answer } | { ok: false; cancelled: boolean; error: string };

/** The most rounds that put groups together, and by how much each must make them fewer to go on. */
const MERGE_ROUNDS = 4;
const WORTH_GOING_ON = 0.9;

class Stopped extends Error {
  constructor(
    message: string,
    readonly cancelled = false,
  ) {
    super(message);
  }
}

/** Runs at most `most` at once, in the order they were given. */
function inTurn(most: number): <T>(work: () => Promise<T>) => Promise<T> {
  let free = most;
  const waiting: (() => void)[] = [];
  return async (work) => {
    if (free > 0) free--;
    else await new Promise<void>((go) => waiting.push(go));
    try {
      return await work();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else free++;
    }
  };
}

/** All results, or the first error, but only after everything has ended: what is on its way is still paid for. */
async function together<T extends readonly unknown[]>(all: { [K in keyof T]: Promise<T[K]> }): Promise<T> {
  await Promise.allSettled(all);
  return (await Promise.all(all)) as unknown as T;
}

const readingOrder = (a: Grouped, b: Grouped) => a.findings[0]! - b.findings[0]!;

export async function reconcile(
  asking: Asking,
  findings: Evidence[],
  { read }: { read: number },
  settings: ReconcilerSettings,
  hooks: ReconcileHooks,
): Promise<ReconcileResult> {
  const from: Material = { asking, findings, read, settings };
  const { columns } = asking;
  const byNumber = new Map(findings.map((f) => [f.number, f]));
  const all = new Set(byNumber.keys());
  const turn = inTurn(settings.concurrency);
  /** Why no further request is sent. */
  let stopped: { why: unknown } | null = null;

  const send = async <S extends z.ZodType>({ system, user }: Request, schema: S): Promise<z.output<S>> => {
    if (hooks.cancelled()) throw new Stopped('Writing the answer was cancelled.', true);
    const res = await chatJsonWithWriterLimit(
      { model: settings.model, system, user, temperature: settings.temperature, reasoningEffort: settings.reasoningEffort },
      schema,
      { who: 'The reconciler’s', after: 'The findings are kept, and no post has to be read again.', repair: repairFor(user) },
    ).catch((err: unknown) => {
      const paid = paidUsage(err);
      if (paid) hooks.charge(paid);
      throw new Stopped(errorMessage(err));
    });
    hooks.charge(res.usage);
    if (res.ok) return res.data;
    const why = res.kind === 'schema' ? res.issues.map((i) => `${i.path.join('.') || 'answer'}: ${i.message}`).join('; ') : res.message.replace(/\.$/, '');
    throw new Stopped(`The reconciler’s answer couldn’t be read, also after asking again: ${why}.`);
  };

  const ask = <S extends z.ZodType>(request: Request, schema: S): Promise<z.output<S>> =>
    turn(async () => {
      if (!stopped) {
        try {
          return await send(request, schema);
        } catch (why) {
          stopped ??= { why };
        }
      }
      throw stopped!.why;
    });

  /** Every finding in one group. A group left with one finding says what that finding says, not what a model made of more. */
  const groupsFrom = (given: Grouped[]): Grouped[] =>
    partition(given, [...all], (g) => g.findings)
      .map(({ group, members }) =>
        members.length > 1
          ? { text: group!.text || alone(byNumber.get(members[0]!)!).text, findings: members.sort((a, b) => a - b) }
          : alone(byNumber.get(members[0]!)!),
      )
      .sort(readingOrder);

  const finish = (sections: AnswerSection[], groups: Grouped[], names: UnifiedName[]): ReconcileResult => ({
    ok: true,
    answer: {
      sections,
      groups: groups.map((g) => ({ ...g, ...sourcesOf(g.findings.map((n) => byNumber.get(n)!), settings.nearDistance) })),
      names,
    },
  });

  /** One round that puts groups together. */
  const merge = async (groups: Grouped[]): Promise<Grouped[]> => {
    const answers = await together(
      mergeRequests(from, groups).map(async ({ request, items }) => {
        const given = await ask(request, mergeSchema);
        return given.groups.map(({ text, groups: named }) => {
          const members = [...new Set(named)].flatMap((n) => items[n - 1] ?? []);
          return { text, members };
        });
      }),
    );
    return partition(answers.flat(), groups.map((_, i) => i), ({ members }) => members.map((g) => groups.indexOf(g)))
      .map(({ group, members }) => {
        const joined = members.map((i) => groups[i]!);
        if (joined.length === 1) return joined[0]!;
        return { text: group!.text || joined[0]!.text, findings: joined.flatMap((g) => g.findings).sort((a, b) => a - b) };
      })
      .sort(readingOrder);
  };

  try {
    const first = firstRequests(from);
    if ('whole' in first) {
      const given = await ask(first.whole, answerSchema);
      return finish(checkSections(given.sections, all), groupsFrom(given.groups), checkNames(given.names, columns, findings));
    }

    // Findings are in the order of their channels, so what several channels say is in different
    // requests: groups of different requests are always compared once. More rounds only shorten the
    // last request, and only while they are worth it.
    const grouping = async (): Promise<Grouped[]> => {
      const answers = await together(
        first.groups.map(async ({ request, items }) => {
          const given = await ask(request, groupSchema);
          const own = new Set(items.map((f) => f.number));
          return given.groups.map((g) => ({ text: g.text, findings: g.findings.filter((n) => own.has(n)) }));
        }),
      );
      let groups = groupsFrom(answers.flat());
      for (let round = 0; round < MERGE_ROUNDS; round++) {
        if (round === 0 ? first.allInOne : lastRequest(from, groups, []).fits) break;
        const before = groups.length;
        groups = await merge(groups);
        if (groups.length > before * WORTH_GOING_ON) break;
      }
      return groups;
    };
    const naming = async (): Promise<UnifiedName[]> => {
      const answers = await together(
        first.names.map(async ({ request, items }) => {
          const given = await ask(request, namesSchema);
          return given.names.flatMap(({ shownAs, values }) => {
            const named = values.flatMap((n) => items[n - 1] ?? []);
            return [...new Set(named.map((v) => v.column))].map((column) => ({
              column,
              shownAs,
              values: named.filter((v) => v.column === column).map((v) => v.value),
            }));
          });
        }),
      );
      return checkNames(answers.flat(), columns, findings);
    };
    const [groups, names] = await together<[Grouped[], UnifiedName[]]>([grouping(), naming()]);
    const given = await ask(lastRequest(from, groups, names).request, writeSchema);
    return finish(checkSections(given.sections, all), groups, names);
  } catch (err) {
    if (!(err instanceof Stopped)) throw err;
    return { ok: false, cancelled: err.cancelled, error: err.message };
  }
}
