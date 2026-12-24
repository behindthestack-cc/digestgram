/**
 * A fake reconciler that says what it would say of all findings at once (`sections`, `groups`, `names`),
 * told to each of the reconciler's requests for its part.
 */

type Asked = Record<string, any>;

/** Which of the reconciler's requests this is, by what it holds. */
export const stageOf = (req: Asked) => ('sets' in req ? 'check' : 'findings' in req ? 'group' : 'posts' in req ? 'write' : 'values' in req ? 'names' : 'merge');

/** The answer to a check that confirms every set as it was proposed. */
export const allSame = (req: Asked) => ({ sets: req.sets.map((s: Asked) => ({ set: s.set, same: s.findings.slice(1).map((f: Asked) => f.finding) })) });

/** The part of `given` that this request asks for; its names by the numbers the request gives their values. */
export function partOf(req: Asked, given: Asked): object {
  switch (stageOf(req)) {
    case 'check':
      return allSame(req);
    case 'group':
      return { groups: given.groups ?? [] };
    case 'merge':
      return { groups: [] };
    case 'write':
      return { sections: given.sections };
    case 'names': {
      const numbersOf = (column: string, value: string) =>
        (req.values as Asked[])
          .filter((v) => v.column.toLowerCase() === column.toLowerCase())
          .flatMap((v) => Object.entries(v.values).flatMap(([n, at]) => (at === value ? [Number(n)] : [])));
      return { names: (given.names ?? []).map((n: Asked) => ({ shownAs: n.shownAs, values: n.values.flatMap((v: string) => numbersOf(n.column, v)) })) };
    }
  }
}

/** The findings that the request which writes is given, by their numbers. */
export const numbersSent = (req: Asked): number[] => (req.groups as Asked[]).flatMap((g) => g.findings as number[]).sort((a, b) => a - b);

/**
 * Asks the fake. It is shown the findings of every request as `findings`: none where a request has none,
 * and for the one that writes the numbers of its groups'. What isn't an answer with `sections` is sent as it is.
 */
export async function staged(req: Asked, answer: (req: Asked) => unknown): Promise<unknown> {
  const findings = stageOf(req) === 'write' ? numbersSent(req).map((finding) => ({ finding })) : (req.findings ?? []);
  const given = await answer({ ...req, findings });
  return typeof given === 'object' && given !== null && 'sections' in given ? partOf(req, given) : given;
}

/** The requests that wrote an answer: one for each time an answer was asked for. */
export const writes = (calls: Asked[]): Asked[] => calls.filter((c) => stageOf(c) === 'write');
