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
import { checkNames, checkSchema, checkSections, groupSchema, mergeSchema, namesSchema, partition, writeSchema, type Grouped } from './check.js';
import { CHECK_TEMPERATURE, saidIn, type Asking, type Stage } from './prompt.js';
import { alone, CHECK_MAX_TOKENS, checkRequests, firstRequests, lastRequest, mergeRequests, sharedValues, sideOf, voiceOf, type Evidence, type Material, type Request, type Run } from './requests.js';
import { sourcesOf } from './sources.js';
import { countsIn, withFacts } from './statements.js';

export type { Evidence };

export type ReconcilerSettings = Material['settings'] & {
  model: string;
  temperature: number;
  reasoningEffort: ChatOptions['reasoningEffort'];
  /** How many requests are on their way at once. */
  concurrency: number;
  /** The most tokens the model writes, where that is known. */
  mostOutput?: number;
};

export interface ReconcileHooks {
  charge(usage: Usage): void;
  cancelled(): boolean;
  /** A request that groups, names, compares or checks failed and is done without; why, in words. */
  skipped?(stage: Stage, why: string): void;
  /** Groups of several findings were checked: how many got an answer, and how many findings it took out. */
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
 * written. The same holds for the requests that check groups, counted by themselves. At most
 * `concurrency` are worked on at once, so at most two more than that are begun.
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
  { read, comments, origins }: { read: number; comments?: Material['comments']; origins?: Material['origins'] },
  settings: ReconcilerSettings,
  hooks: ReconcileHooks,
): Promise<ReconcileResult> {
  const from: Material = { asking, findings, read, settings, ...(comments ? { comments } : {}), ...(origins ? { origins } : {}) };
  const { columns } = asking;
  const byNumber = new Map(findings.map((f) => [f.number, f]));
  const all = new Set(byNumber.keys());
  const turn = inTurn(settings.concurrency);
  /** Why no further request is sent. */
  let stopped: { why: unknown } | null = null;

  /** Whether a request that groups, names, compares or checks got no usable answer in the end. */
  let uncompared = false;

  /** Requests that are given up together, once none of them has been answered usably (`NEVER_FITS_RUNS`). */
  const givenUpTogether = () => {
    const workTurn = inTurn(settings.concurrency);
    let useless = 0;
    const requests = {
      usable: false,
      gaveUp: false,
      /** Does `work`, whose result is `useful` if it got a usable answer; `skipped` is the result once these are given up. */
      run: <T>(stage: Stage, work: () => Promise<T>, useful: (given: T) => boolean, skipped: T): Promise<T> =>
        workTurn(async () => {
          if (requests.gaveUp) {
            uncompared = true;
            return skipped;
          }
          const given = await work();
          if (useful(given)) requests.usable = true;
          else if (++useless >= NEVER_FITS_RUNS && !requests.usable && !requests.gaveUp) {
            requests.gaveUp = true;
            hooks.skipped?.(stage, 'No request has been answered usably, so no more of these are asked.');
          }
          return given;
        }),
    };
    return requests;
  };
  /** Those that group, name and compare. */
  const putting = givenUpTogether();
  const checking = givenUpTogether();

  /**
   * Sends one request that is asked for less when its answer doesn't fit: nothing gives it more room.
   * A request that fails otherwise is done without, unless the key or the credit is refused: that ends
   * the writing.
   */
  const sendOnce = async <S extends z.ZodType>({ stage, system, user }: Request, schema: S): Promise<Got<z.output<S>>> => {
    const { writerMaxTokens, writerTimeoutMs: timeoutMs } = getConfig().llm;
    const maxTokens = stage === 'check' ? Math.min(CHECK_MAX_TOKENS, writerMaxTokens, settings.mostOutput ?? Infinity) : writerMaxTokens;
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
      if (status === 401 || status === 402) throw new Stopped(why);
      return without(stage, why);
    }
    hooks.charge(res.usage);
    if (res.ok) return { data: res.data };
    if (res.cutOff) {
      return { broke: { chars: res.text?.length ?? 0, begun: begunIn(stage, res.text ?? '') } };
    }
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
    { items, of, worth }: Pick<Run<T>, 'items' | 'of' | 'worth'>,
    schema: S,
    halvings = 0,
  ): Promise<{ items: T[]; data: z.output<S> }[]> => {
    // One of the halves may have nothing to put together.
    if (!worth(items) || putting.gaveUp) return [];
    const got = await ask(() => sendOnce(of(items), schema));
    if ('data' in got) {
      putting.usable = true;
      return [{ items, data: got.data }];
    }
    if ('failed' in got) return [];
    const at = Math.ceil(items.length / 2);
    const [firstHalf, secondHalf] = [items.slice(0, at), items.slice(at)];
    const halve = halvings < MOST_HALVINGS && (worth(firstHalf) || worth(secondHalf));
    hooks.cutOff?.(stage, got.broke, halve);
    if (!halve) {
      uncompared = true;
      return [];
    }
    if (stage === 'group') groupsHalved = true;
    const [first, second] = await together<[{ items: T[]; data: z.output<S> }[], { items: T[]; data: z.output<S> }[]]>([
      askRun(stage, { items: firstHalf, of, worth }, schema, halvings + 1),
      askRun(stage, { items: secondHalf, of, worth }, schema, halvings + 1),
    ]);
    return [...first, ...second];
  };

  /** One run from its first request to its last half, unless it is given up before it begins. */
  const wholeRun = <T, S extends z.ZodType>(stage: Stage, run: Run<T>, schema: S): Promise<{ items: T[]; data: z.output<S> }[]> =>
    putting.run(stage, () => askRun(stage, run, schema), (given) => given.length > 0, []);

  /** What was put together, cut where its findings differ in a fixed column; the order is kept. */
  const apartBySide = <T>(members: T[], finding: (m: T) => number): T[][] => {
    const sides = new Map<string, T[]>();
    for (const m of members) {
      const side = sideOf(columns, byNumber.get(finding(m))!);
      sides.set(side, [...(sides.get(side) ?? []), m]);
    }
    return [...sides.values()];
  };

  /** Two findings of one post, or of one comment, never say the same: the later one goes on alone. */
  const apartByPost = <T>(members: T[], findings: (m: T) => number[]): T[][] => {
    const posts = new Set<string>();
    const kept: T[] = [];
    const out: T[][] = [];
    for (const m of members) {
      const own = findings(m).map((n) => voiceOf(byNumber.get(n)!));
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
    const answered = new Set<number>();
    let takenOut = 0;
    await together(
      requests.map(async ({ request, sets }) => {
        const got = await checking.run<Got<z.output<typeof checkSchema>>>(
          'check',
          () => ask(() => sendOnce(request, checkSchema)),
          (given) => 'data' in given,
          { failed: true },
        );
        if (!('data' in got)) {
          uncompared = true;
          if ('broke' in got) hooks.cutOff?.('check', got.broke, false);
          return;
        }
        sets.forEach(({ group, findings }, i) => {
          const said = got.data.sets.filter((s) => s.set === i + 1);
          if (said.length === 0) {
            uncompared = true;
            return;
          }
          answered.add(group);
          const [measure, ...others] = findings as [number, ...number[]];
          for (const n of others) {
            if (said.every((s) => s.same.includes(n))) same.set(group, (same.get(group) ?? new Set([measure])).add(n));
            else takenOut++;
          }
        });
      }),
    );
    if (answered.size > 0) hooks.checked?.(answered.size, takenOut);
    return groups.flatMap((g, i) => {
      if (g.findings.length < 2) return [g];
      const kept = g.findings.filter((n) => same.get(i)?.has(n));
      const rest = g.findings.filter((n) => !kept.includes(n)).map((n) => alone(byNumber.get(n)!));
      return [...(kept.length > 0 ? [{ text: g.text, findings: kept }] : []), ...rest];
    }).sort(readingOrder);
  };

  const shownAsOf = (names: UnifiedName[]) => new Map(names.map((n) => [JSON.stringify([n.column, n.value]), n.shownAs]));

  const finish = (sections: AnswerSection[], groups: Grouped[], names: UnifiedName[]): ReconcileResult => ({
    ok: true,
    answer: {
      sections,
      groups: groups.map((g) => ({
        ...g,
        ...sourcesOf(g.findings.map((n) => byNumber.get(n)!), settings.nearDistance),
        values: sharedValues(g, byNumber, columns, shownAsOf(names)),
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

  /** Group and name, compare the groups, check them, then write from them. */
  const inSteps = async (): Promise<ReconcileResult> => {
    const first = firstRequests(from);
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
    const sections = checkSections(given.sections, all);
    // Without comments an answer is stored as it was before them.
    return finish(comments ? withFacts(sections, byNumber, countsIn(JSON.parse(last.user))) : sections, groups, names);
  };

  try {
    return await inSteps();
  } catch (err) {
    if (!(err instanceof Stopped)) throw err;
    return { ok: false, cancelled: err.cancelled, error: err.message };
  }
}
