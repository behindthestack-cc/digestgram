/**
 * A fake reconciler that says what it would say of all findings at once (`sections`, `groups`, `names`),
 * told to each of the reconciler's requests for its part. The request that writes is shown the numbers of
 * its groups' findings as `findings`. A check confirms every set, unless the fake answers it itself.
 */

type Asked = Record<string, any>;

const stageOf = (req: Asked) => ('sets' in req ? 'check' : 'findings' in req ? 'group' : 'posts' in req ? 'write' : 'values' in req ? 'names' : 'merge');

export async function staged(req: Asked, answer: (req: Asked) => unknown): Promise<unknown> {
  const stage = stageOf(req);
  const numbers = () => (req.groups as Asked[]).flatMap((g) => g.findings as number[]).sort((a, b) => a - b);
  const shown = stage === 'write' ? { ...req, findings: numbers().map((finding) => ({ finding })) } : stage === 'group' || stage === 'check' ? { findings: [], ...req } : { ...req, findings: [] };
  const given = (await answer(shown)) as Asked | string;
  if (typeof given !== 'object' || given === null || !('sections' in given)) return given;
  if (stage === 'check') return { sets: req.sets.map((s: Asked) => ({ set: s.set, same: s.findings.slice(1).map((f: Asked) => f.finding) })) };
  if (stage === 'group') return { groups: given.groups ?? [] };
  if (stage === 'write') return { sections: given.sections };
  if (stage === 'merge') return { groups: [] };
  const numberOf = (column: string, value: string) =>
    (req.values as Asked[]).flatMap((v) => (v.column.toLowerCase() === column.toLowerCase() ? Object.entries(v.values).flatMap(([n, at]) => (at === value ? [Number(n)] : [])) : []));
  return { names: (given.names ?? []).map((n: Asked) => ({ shownAs: n.shownAs, values: n.values.flatMap((v: string) => numberOf(n.column, v)) })) };
}

/** The requests that wrote an answer: one for each time an answer was asked for. */
export const writes = (calls: Asked[]): Asked[] => calls.filter((c) => stageOf(c) === 'write');

/** The findings that the request which writes is given, by their numbers. */
export const numbersSent = (req: Asked): number[] => (req.groups as Asked[]).flatMap((g) => g.findings as number[]).sort((a, b) => a - b);
