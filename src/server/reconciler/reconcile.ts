// The reconciler (#106): from a question, its columns and the findings that may be used to a written
// answer that code has checked. It knows no run, page or database, so that writing again, completing
// and following up use it too (#108, #109, #113).

import type { z } from 'zod';
import type { ChatOptions } from '../llm.js';
import { repairFor } from '../structuredChat.js';
import { paidUsage, type Usage } from '../usage.js';
import { errorMessage, mapPool } from '../util.js';
import { chatJsonWithWriterLimit } from '../writerLimit.js';
import type { Answer, AnswerSection, FindingGroup, UnifiedName } from '../../shared/answers.js';
import { countFindings, type Countable } from '../../shared/findingCounts.js';
import { answerSchema, checkNames, checkSections, groupSchema, mergeSchema, partition, writeSchema, type Grouped } from './check.js';
import {
  answerUser,
  findingChars,
  groupUser,
  mergeUser,
  systemPrompt,
  writeUser,
  type Asking,
  type SentFinding,
  type Stage,
} from './prompt.js';
import { sourcesOf, type Sourced } from './sources.js';

/** A finding that the answer may rest on: verified, not excluded. */
export interface Evidence extends Countable, SentFinding, Sourced {
  values: Countable['values'];
}

export interface ReconcilerSettings {
  model: string;
  instructions: string;
  temperature: number;
  reasoningEffort: ChatOptions['reasoningEffort'];
  /** The most characters of one request. */
  inputChars: number;
  /** How different the hashes of two posts may be and still be one text. */
  nearDistance: number;
  concurrency: number;
}

export interface ReconcileHooks {
  charge(usage: Usage): void;
  cancelled(): boolean;
}

export type ReconcileResult = { ok: true; answer: Answer } | { ok: false; cancelled: boolean; error: string };

class Stopped extends Error {
  constructor(
    message: string,
    readonly cancelled = false,
  ) {
    super(message);
  }
}

/** The list in runs of at most `room` characters, each with at least `least` items. */
function packed<T>(items: T[], size: (item: T) => number, room: number, least: number): T[][] {
  const runs: T[][] = [];
  let run: T[] = [];
  let chars = 0;
  for (const item of items) {
    const length = size(item);
    if (run.length >= least && chars + length > room) {
      runs.push(run);
      run = [];
      chars = 0;
    }
    run.push(item);
    chars += length;
  }
  if (run.length > 0) runs.push(run);
  return runs;
}

/** The request that is sent first: the whole answer's, or the first part of the findings' when they don't fit into one. */
export function firstRequest(
  asking: Asking,
  findings: Evidence[],
  { read }: { read: number },
  settings: Pick<ReconcilerSettings, 'instructions' | 'inputChars'>,
): { stage: 'answer' | 'group'; system: string; user: string; chunks: Evidence[][] } {
  const posts = { read, withFindings: new Set(findings.map((f) => f.postId)).size };
  const whole = answerUser(asking, posts, countFindings(findings, asking.columns), findings);
  const system = systemPrompt('answer', settings.instructions);
  if (system.length + whole.length <= settings.inputChars) return { stage: 'answer', system, user: whole, chunks: [] };
  const grouping = systemPrompt('group', settings.instructions);
  const room = settings.inputChars - grouping.length - groupUser(asking, []).length;
  const chunks = packed(findings, (f) => findingChars(f, asking.columns), room, 1);
  return { stage: 'group', system: grouping, user: groupUser(asking, chunks[0]!), chunks };
}

const readingOrder = (a: Grouped, b: Grouped) => a.findings[0]! - b.findings[0]!;

export async function reconcile(
  asking: Asking,
  findings: Evidence[],
  { read }: { read: number },
  settings: ReconcilerSettings,
  hooks: ReconcileHooks,
): Promise<ReconcileResult> {
  const { columns } = asking;
  const posts = { read, withFindings: new Set(findings.map((f) => f.postId)).size };
  const counts = countFindings(findings, columns);
  const byNumber = new Map(findings.map((f) => [f.number, f]));
  const values = columns.map((_, i) => new Set(findings.map((f) => f.values[i]?.value ?? '')));
  const all = new Set(byNumber.keys());
  const ownText = (n: number) => byNumber.get(n)!.translation.trim() || byNumber.get(n)!.quote;
  const sized = (stage: Stage, user: string) => systemPrompt(stage, settings.instructions).length + user.length;

  const ask = async <S extends z.ZodType>(stage: Stage, user: string, schema: S): Promise<z.output<S>> => {
    if (hooks.cancelled()) throw new Stopped('Writing the answer was cancelled.', true);
    const res = await chatJsonWithWriterLimit(
      {
        model: settings.model,
        system: systemPrompt(stage, settings.instructions),
        user,
        temperature: settings.temperature,
        reasoningEffort: settings.reasoningEffort,
      },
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

  /** Asks for every item of a round, a few at a time, and stops asking once one has failed. */
  const round = async <T, R>(items: T[], one: (item: T) => Promise<R>): Promise<R[]> => {
    let broken = false;
    return mapPool(items, settings.concurrency, async (item) => {
      if (broken) return undefined as R;
      try {
        return await one(item);
      } catch (err) {
        broken = true;
        throw err;
      }
    });
  };

  const finish = (sections: AnswerSection[], grouped: Grouped[], names: UnifiedName[]): ReconcileResult => {
    const groups: FindingGroup[] = grouped.sort(readingOrder).map((g) => ({
      text: g.text,
      findings: g.findings,
      ...sourcesOf(g.findings.map((n) => byNumber.get(n)!), settings.nearDistance),
    }));
    return { ok: true, answer: { sections, groups, names } };
  };

  const groupsFrom = (given: Grouped[], numbers: number[]): Grouped[] =>
    partition(given, numbers, (g) => g.findings).map(({ group, members }) => ({ text: group?.text || ownText(members[0]!), findings: members }));

  try {
    const first = firstRequest(asking, findings, { read }, settings);
    if (first.stage === 'answer') {
      const given = await ask('answer', first.user, answerSchema);
      return finish(checkSections(given.sections, all), groupsFrom(given.groups, [...all]), checkNames(given.names, columns, values));
    }

    const roomAfter = (stage: Stage, empty: string) => settings.inputChars - sized(stage, empty);
    const answers = await round(first.chunks, async (chunk) => ({ chunk, given: await ask('group', groupUser(asking, chunk), groupSchema) }));
    let groups = answers.flatMap(({ chunk, given }) => groupsFrom(given.groups, chunk.map((f) => f.number)));
    const names = checkNames(answers.flatMap(({ given }) => given.names), columns, values);

    const write = () =>
      writeUser(
        asking,
        posts,
        counts,
        names,
        groups.sort(readingOrder).map((g) => ({
          text: g.text,
          channels: new Set(g.findings.map((n) => byNumber.get(n)!.channelId)).size,
          findings: g.findings,
        })),
      );
    // While the groups don't fit into one request, groups that say the same are put together. Every
    // round that goes on has made them fewer, so this ends.
    let last = write();
    while (sized('write', last) > settings.inputChars && groups.length > 1) {
      const before = groups.length;
      const numbered = groups.map((g, i) => ({ group: i + 1, text: g.text }));
      const runs = packed(numbered, (g) => JSON.stringify(g).length + 1, roomAfter('merge', mergeUser(asking, [])), 2);
      const merged = await round(runs, async (run) => ({ run, given: await ask('merge', mergeUser(asking, run), mergeSchema) }));
      const old = groups;
      groups = merged.flatMap(({ run, given }) =>
        partition(given.groups, run.map((g) => g.group), (g) => g.groups).map(({ group, members }) => ({
          text: (members.length > 1 && group?.text) || old[members[0]! - 1]!.text,
          findings: members.flatMap((n) => old[n - 1]!.findings).sort((a, b) => a - b),
        })),
      );
      last = write();
      if (groups.length >= before) break;
    }
    const given = await ask('write', last, writeSchema);
    return finish(checkSections(given.sections, all), groups, names);
  } catch (err) {
    if (!(err instanceof Stopped)) throw err;
    return { ok: false, cancelled: err.cancelled, error: err.message };
  }
}
