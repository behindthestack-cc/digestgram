// The reconciler (#106): from a question, its columns and the findings that may be used to a written
// answer that code has checked. It knows no run, page or database, so that writing again, completing
// and following up use it too (#108, #109, #113).

import type { z } from 'zod';
import { getConfig } from '../config.js';
import { moreTime } from '../failureWords.js';
import type { ChatOptions, NoAnswer } from '../llm.js';
import type { CutOff } from '../outputLimit.js';
import { chatJson, repairFor } from '../structuredChat.js';
import { paidUsage, type Usage } from '../usage.js';
import { errorMessage } from '../util.js';
import { chatJsonWithWriterLimit } from '../writerLimit.js';
import type { Answer, AnswerSection, UnifiedName } from '../../shared/answers.js';
import { answerSchema, checkNames, checkSchema, checkSections, groupSchema, mergeSchema, namesSchema, partition, writeSchema, type Grouped } from './check.js';
import { CHECK_TEMPERATURE, saidIn, type Asking, type Stage } from './prompt.js';
import { alone, checkRequests, firstRequests, lastRequest, mergeRequests, sideOf, valuesOf, type Evidence, type FirstRuns, type Material, type Request, type Run } from './requests.js';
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
  /** A request that groups, names or compares failed and is done without; why, in words. */
  skipped?(stage: Stage, why: string): void;
  /** The groups of several findings were checked: how many there were, and how many findings were taken out. */
  checked?(sets: number, takenOut: number): void;
  /** An answer didn't fit; `halved` says whether what it was about is asked in two halves now. */
  cutOff?(stage: Stage, came: { chars: number; begun: number }, halved: boolean): void;
}

/**
 * How often a request that groups or names is halved: 1, 2 and 4, so at most 7 requests, each with
 * one repair round at the most.
 */
export const MOST_HALVINGS = 2;

/**
 * Once this many runs that group, name or compare have ended and no request of them has given a usable
 * answer, the others aren't asked: what they were about goes on as it is, and the answer is still
 * written. At most `concurrency` runs are worked on at once, so at most two more than that are begun.
 */
export const NEVER_FITS_RUNS = 3;

/** An answer that broke off: how much of it came, never its text. */
interface Broke {
  chars: number;
  begun: number;
}

/** `failed`: no usable answer for another reason than its length; what it was about goes on as it is. */
type Got<T> = { data: T } | { broke: Broke } | { failed: true };

/** How many groups, names or statements the text of a broken answer had begun. */
const begunIn = (stage: Stage, text: string): number =>
  text.match(
    stage === 'group' || stage === 'merge' ? /\[\s*\d/g : stage === 'names' ? /"shownAs"\s*:/g : stage === 'check' ? /"set"\s*:/g : /"text"\s*:/g,
  )?.length ?? 0;

export type ReconcileResult = { ok: true; answer: Answer } | { ok: false; cancelled: boolean; error: string };

/** The most rounds that put groups together, and by how much each must make them fewer to go on. */
const MERGE_ROUNDS = 4;
const KEPT = 'The findings are kept, and no post has to be read again.';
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

  /** Whether a request that groups, names or compares got no usable answer in the end. */
  let uncompared = false;
  let usable = false;
  let useless = 0;
  let gaveUp = false;
  const runTurn = inTurn(settings.concurrency);

  /**
   * Sends one request that is asked for less when its answer doesn't fit: nothing gives it more room.
   * A request that fails otherwise is done without, unless it is the one that writes everything, or the
   * key or the credit is refused: those end the writing.
   */
  const sendOnce = async <S extends z.ZodType>({ stage, system, user }: Request, schema: S): Promise<Got<z.output<S>>> => {
    const { writerMaxTokens: maxTokens, writerTimeoutMs: timeoutMs } = getConfig().llm;
    let res: Awaited<ReturnType<typeof chatJson<S>>>;
    try {
      res = await chatJson(
        { model: settings.model, system, user, temperature: stage === 'check' ? CHECK_TEMPERATURE : settings.temperature, reasoningEffort: settings.reasoningEffort, maxTokens, timeoutMs },
        schema,
        { repair: repairFor(user), oneTry: true },
      );
    } catch (err) {
      const paid = paidUsage(err);
      if (paid) hooks.charge(paid);
      const { cutOff, noAnswer, status } = err as { cutOff?: CutOff; noAnswer?: NoAnswer; status?: number };
      if (cutOff) return { broke: { chars: 0, begun: 0 } };
      const why = errorMessage(err) + (noAnswer === 'timed_out' ? moreTime('llm.writerTimeoutMs') : '');
      if (stage === 'answer' || status === 401 || status === 402) throw new Stopped(why);
      return without(stage, why);
    }
    hooks.charge(res.usage);
    if (res.ok) return { data: res.data };
    if (res.cutOff) {
      return { broke: { chars: res.text?.length ?? 0, begun: begunIn(stage, res.text ?? '') } };
    }
    if (stage === 'answer') throw unreadable(res);
    return without(stage, unreadable(res).message);
  };

  const without = (stage: Stage, why: string): { failed: true } => {
    uncompared = true;
    hooks.skipped?.(stage, why);
    return { failed: true };
  };

  const unreadable = (res: { kind: string; issues?: z.ZodError['issues']; message?: string }) => {
    const why = res.kind === 'schema' ? res.issues!.map((i) => `${i.path.join('.') || 'answer'}: ${i.message}`).join('; ') : res.message!.replace(/\.$/, '');
    return new Stopped(`The reconciler’s answer couldn’t be read, also after asking again: ${why}.`);
  };

  /** The request that writes from the groups: asked once more with more room, as the writer is. */
  const sendLast = async <S extends z.ZodType>({ system, user }: Request, schema: S): Promise<z.output<S>> => {
    const res = await chatJsonWithWriterLimit(
      { model: settings.model, system, user, temperature: settings.temperature, reasoningEffort: settings.reasoningEffort },
      schema,
      { who: 'The reconciler’s', after: KEPT, repair: repairFor(user) },
    ).catch((err: unknown) => {
      const paid = paidUsage(err);
      if (paid) hooks.charge(paid);
      throw new Stopped(errorMessage(err));
    });
    hooks.charge(res.usage);
    if (res.ok) return res.data;
    throw unreadable(res);
  };

  /** Runs a request in its turn, unless one has failed or the run was cancelled. */
  const ask = <T>(send: () => Promise<T>): Promise<T> =>
    turn(async () => {
      if (!stopped) {
        try {
          if (hooks.cancelled()) throw new Stopped('Writing the answer was cancelled.', true);
          return await send();
        } catch (why) {
          stopped ??= { why };
        }
      }
      throw stopped!.why;
    });

  /** Whether a request that groups was halved, so that its groups are still to be compared. */
  let groupsHalved = false;

  /** A run's request; when its answer doesn't fit, its items in halves, at most `MOST_HALVINGS` times. */
  const askRun = async <T, S extends z.ZodType>(
    stage: Stage,
    { items, of }: Pick<Run<T>, 'items' | 'of'>,
    schema: S,
    halvings = 0,
  ): Promise<{ items: T[]; data: z.output<S> }[]> => {
    // A half of one has nothing to put together.
    if (items.length < 2 || gaveUp) return [];
    const got = await ask(() => sendOnce(of(items), schema));
    if ('data' in got) {
      usable = true;
      return [{ items, data: got.data }];
    }
    if ('failed' in got) return [];
    const halve = halvings < MOST_HALVINGS && items.length > 2;
    hooks.cutOff?.(stage, got.broke, halve);
    if (!halve) {
      uncompared = true;
      return [];
    }
    if (stage === 'group') groupsHalved = true;
    const at = Math.ceil(items.length / 2);
    const [first, second] = await together<[{ items: T[]; data: z.output<S> }[], { items: T[]; data: z.output<S> }[]]>([
      askRun(stage, { items: items.slice(0, at), of }, schema, halvings + 1),
      askRun(stage, { items: items.slice(at), of }, schema, halvings + 1),
    ]);
    return [...first, ...second];
  };

  /** One run from its first request to its last half, unless it is given up before it begins. */
  const wholeRun = <T, S extends z.ZodType>(stage: Stage, run: Run<T>, schema: S): Promise<{ items: T[]; data: z.output<S> }[]> =>
    runTurn(async () => {
      if (gaveUp) {
        uncompared = true;
        return [];
      }
      const given = await askRun(stage, run, schema);
      if (given.length === 0 && ++useless >= NEVER_FITS_RUNS && !usable && !gaveUp) {
        gaveUp = true;
        hooks.skipped?.(stage, 'No request has been answered usably, so no more of these are asked.');
      }
      return given;
    });

  /** What was put together, cut where its findings differ in a fixed column; the order is kept. */
  const apartBySide = <T>(members: T[], finding: (m: T) => number): T[][] => {
    const sides = new Map<string, T[]>();
    for (const m of members) {
      const side = sideOf(columns, byNumber.get(finding(m))!);
      sides.set(side, [...(sides.get(side) ?? []), m]);
    }
    return [...sides.values()];
  };

  /** Two findings of one post never say the same: the later one goes on alone. */
  const apartByPost = <T>(members: T[], findings: (m: T) => number[]): T[][] => {
    const posts = new Set<number>();
    const kept: T[] = [];
    const out: T[][] = [];
    for (const m of members) {
      const own = findings(m).map((n) => byNumber.get(n)!.postId);
      if (own.some((p) => posts.has(p))) out.push([m]);
      else kept.push(m), own.forEach((p) => posts.add(p));
    }
    return [kept, ...out];
  };

  const ascending = (numbers: number[]) => [...numbers].sort((a, b) => a - b);

  /**
   * Every finding in one group, which says what its first finding says: the one named as saying it
   * best. Never one group for findings of two values of a fixed list, whatever a model made of them.
   */
  const groupsFrom = (given: number[][]): Grouped[] =>
    partition(given, [...all], (g) => g)
      .flatMap(({ members }) => apartBySide(members, (n) => n))
      .flatMap((members) => apartByPost(members, (n) => [n]))
      .map((members) => ({ text: saidIn(byNumber.get(members[0]!)!), findings: ascending(members) }))
      .sort(readingOrder);

  /**
   * The groups with only what a check confirmed to say the same as their measure (#130). What the
   * answer doesn't confirm stands alone, also everything of a request that gave no usable answer:
   * a page never counts a channel on the word of an unchecked group.
   */
  const confirmed = async (groups: Grouped[]): Promise<Grouped[]> => {
    const requests = checkRequests(from, groups);
    if (requests.length === 0) return groups;
    const same = new Map<number, Set<number>>();
    await together(
      requests.map(async ({ request, sets }) => {
        const got = await ask(() => sendOnce(request, checkSchema));
        if (!('data' in got)) {
          uncompared = true;
          if ('broke' in got) hooks.cutOff?.('check', got.broke, false);
          return;
        }
        sets.forEach(({ group, findings }, i) => {
          const said = got.data.sets.filter((s) => s.set === i + 1);
          if (said.length === 0) uncompared = true;
          for (const n of findings.slice(1)) {
            if (said.length > 0 && said.every((s) => s.same.includes(n))) same.set(group, (same.get(group) ?? new Set([findings[0]!])).add(n));
          }
        });
      }),
    );
    let sets = 0;
    let takenOut = 0;
    const checked = groups.flatMap((g, i) => {
      if (g.findings.length < 2) return [g];
      const kept = g.findings.filter((n) => same.get(i)?.has(n));
      sets++;
      takenOut += g.findings.length - kept.length;
      const rest = g.findings.filter((n) => !kept.includes(n)).map((n) => alone(byNumber.get(n)!));
      return [...(kept.length > 0 ? [{ text: g.text, findings: kept }] : []), ...rest];
    });
    hooks.checked?.(sets, takenOut);
    return checked.sort(readingOrder);
  };

  const shownAsOf = (names: UnifiedName[]) => new Map(names.map((n) => [JSON.stringify([n.column, n.value]), n.shownAs]));

  /** The values that all findings of a group have, names as they are unified: the rest is in the table. */
  const sharedValues = (g: Grouped, shownAs: ReadonlyMap<string, string>) =>
    columns.flatMap(({ name }, i) => {
      const each = g.findings.map((n) => valuesOf({ text: g.text, findings: [n] }, byNumber, columns, shownAs)[name]?.[0]);
      return each.every((v) => v !== undefined && v === each[0]) ? [{ column: name, values: [each[0]!] }] : [];
    });

  const finish = (sections: AnswerSection[], groups: Grouped[], names: UnifiedName[]): ReconcileResult => ({
    ok: true,
    answer: {
      sections,
      groups: groups.map((g) => ({
        ...g,
        ...sourcesOf(g.findings.map((n) => byNumber.get(n)!), settings.nearDistance),
        values: sharedValues(g, shownAsOf(names)),
      })),
      names,
      ...(uncompared ? { uncompared: true as const } : {}),
    },
  });

  /** One round that puts groups together. */
  const merge = async (groups: Grouped[]): Promise<Grouped[]> => {
    const answers = await together(
      mergeRequests(from, groups).map(async (run) => {
        const given = await wholeRun('merge', run, mergeSchema);
        return given.flatMap(({ items, data }) => data.groups.map((named) => named.flatMap((n) => items[n - 1] ?? [])));
      }),
    );
    const places = answers.flat().map((members) => members.map((g) => groups.indexOf(g)));
    return partition(places, groups.map((_, i) => i), (g) => g)
      .flatMap(({ members }) => apartBySide(members.map((i) => groups[i]!), (g) => g.findings[0]!))
      .flatMap((joined) => apartByPost(joined, (g) => g.findings))
      .map((joined) => ({ text: joined[0]!.text, findings: ascending(joined.flatMap((g) => g.findings)) }))
      .sort(readingOrder);
  };

  /** The answer from several requests: group and name, compare the groups, then write from them. */
  const inSteps = async (first: FirstRuns): Promise<ReconcileResult> => {
    // Findings are in the order of their channels, so what several channels say is in different
    // requests: groups of different requests are always compared once, those most likely to say the
    // same with each other. More rounds only shorten the last request, and only while they are worth it.
    const grouping = async (): Promise<Grouped[]> => {
      let answered = first.groups.length === 0;
      const answers = await together(
        first.groups.map(async (run) => {
          const given = await wholeRun('group', run, groupSchema);
          answered ||= given.length > 0;
          return given.flatMap(({ items, data }) => {
            const own = new Set(items.map((f) => f.number));
            return data.groups.map((g) => g.filter((n) => own.has(n)));
          });
        }),
      );
      let groups = groupsFrom(answers.flat());
      // Where no grouping request was answered, the model isn't asked to compare hundreds of single findings.
      for (let round = 0; answered && round < MERGE_ROUNDS; round++) {
        if (round === 0 ? first.allInOne && !groupsHalved : lastRequest(from, groups, []).fits) break;
        const before = groups.length;
        groups = await merge(groups);
        if (groups.length > before * WORTH_GOING_ON) break;
      }
      return groups;
    };
    const naming = async (): Promise<UnifiedName[]> => {
      const answers = await together(
        first.names.map(async (run) => {
          const given = await wholeRun('names', run, namesSchema);
          return given.flatMap(({ items, data }) =>
            data.names.flatMap(({ shownAs, values }) => {
              const named = values.flatMap((n) => items[n - 1] ?? []);
              return [...new Set(named.map((v) => v.column))].map((column) => ({
                column,
                shownAs,
                values: named.filter((v) => v.column === column).map((v) => v.value),
              }));
            }),
          );
        }),
      );
      return checkNames(answers.flat(), columns, findings);
    };
    const [proposed, names] = await together<[Grouped[], UnifiedName[]]>([grouping(), naming()]);
    const groups = await confirmed(proposed);
    const last = lastRequest(from, groups, names).request;
    const given = await ask(() => sendLast(last, writeSchema));
    return finish(checkSections(given.sections, all), groups, names);
  };

  try {
    const first = firstRequests(from);
    if (!('whole' in first)) return await inSteps(first);
    const got = await ask(() => sendOnce(first.whole, answerSchema));
    if ('broke' in got) {
      // One request that writes everything didn't fit: the same work in several.
      hooks.cutOff?.('answer', got.broke, false);
      return await inSteps(firstRequests(from, { apart: true }) as FirstRuns);
    }
    // The request that writes everything is never done without: it gives data or ends the writing.
    const { data } = got as { data: z.output<typeof answerSchema> };
    const groups = await confirmed(groupsFrom(data.groups));
    return finish(checkSections(data.sections, all), groups, checkNames(data.names, columns, findings));
  } catch (err) {
    if (!(err instanceof Stopped)) throw err;
    return { ok: false, cancelled: err.cancelled, error: err.message };
  }
}
