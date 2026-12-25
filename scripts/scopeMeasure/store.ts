/**
 * Every answer the measurement paid for, in one file of lines, written before and after each request.
 * A stop at any moment leaves what was paid: a request that got no answer counts as paid at what was
 * reserved for it, and its posts are asked again.
 */
import fs from 'node:fs';

/** A request is taken to cost half as much again as its estimate: what is billed is known only afterwards. */
export const RESERVE = 1.5;

export type Step = 'jev' | 'read';

export interface Line {
  t: 'reserve' | 'done' | 'note';
  id?: string;
  step?: Step | 'words' | 'prices' | 'plan-read';
  q?: string;
  usd?: number;
  answers?: { id: number; value: number | boolean | null }[];
  [key: string]: unknown;
}

export interface Store {
  lines(): Line[];
  add(line: Line): void;
  /** What was paid: every answered request, and what was reserved for one without an answer. */
  spent(): number;
  /** The stored answers of a step for one question, by post id. */
  answers(step: Step, q: string): Map<number, number | boolean | null>;
}

export function openStore(file: string): Store {
  const lines: Line[] = fs.existsSync(file)
    ? fs
        .readFileSync(file, 'utf8')
        .split('\n')
        // A line cut off by a stop is not an answer.
        .flatMap((l) => {
          try {
            return l ? [JSON.parse(l) as Line] : [];
          } catch {
            return [];
          }
        })
    : [];
  return {
    lines: () => lines,
    add(line) {
      lines.push(line);
      fs.appendFileSync(file, `${JSON.stringify(line)}\n`);
    },
    spent() {
      const done = new Set(lines.filter((l) => l.t === 'done').map((l) => l.id));
      return lines.reduce((sum, l) => sum + (l.t === 'done' || (l.t === 'reserve' && !done.has(l.id)) ? (l.usd ?? 0) : 0), 0);
    },
    answers(step, q) {
      return new Map(lines.filter((l) => l.t === 'done' && l.step === step && l.q === q).flatMap((l) => (l.answers ?? []).map((a) => [a.id, a.value] as const)));
    },
  };
}

export interface Spending<T> {
  step: Step;
  q: string;
  items: T[];
  size: number;
  maxUsd: number;
  /** Ids of the items, to leave out those answered already; the item itself when it is a number. */
  idOf?: (item: T) => number;
  estimate: (batch: T[]) => number;
  call: (batch: T[]) => Promise<{ usd: number; answers: { id: number; value: number | boolean | null }[]; more?: object }>;
  log?: (text: string) => void;
}

/** Asks what has no stored answer, one request at a time, and stops before one that could go over. */
export async function spend<T>(store: Store, s: Spending<T>): Promise<{ asked: number; failed: number; stopped: boolean }> {
  const idOf = s.idOf ?? ((item: T) => item as number);
  const had = store.answers(s.step, s.q);
  const open = s.items.filter((item) => !had.has(idOf(item)));
  let asked = 0;
  let failed = 0;
  let dearest = 0;
  for (let at = 0; at < open.length; at += s.size) {
    const batch = open.slice(at, at + s.size);
    const reserve = Math.max(RESERVE * s.estimate(batch), dearest);
    if (store.spent() + reserve > s.maxUsd) return { asked, failed, stopped: true };
    const id = `${s.step}-${s.q}-${store.lines().length}`;
    store.add({ t: 'reserve', id, step: s.step, q: s.q, usd: reserve });
    try {
      const res = await s.call(batch);
      store.add({ t: 'done', id, step: s.step, q: s.q, usd: res.usd, answers: res.answers, ...res.more });
      dearest = Math.max(dearest, res.usd);
      asked += batch.length;
    } catch (err) {
      failed++;
      s.log?.(`A request got no answer: ${(err as Error).message}`);
    }
  }
  return { asked, failed, stopped: false };
}
