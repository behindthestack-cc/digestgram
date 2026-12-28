/**
 * The fields that existing API answers have gained since each recording in tests/recorded/ was
 * made, one list per recording. The recorder takes exactly these out of today's answers, so that everything else is compared as before, order
 * and all. A field that isn't listed here makes the comparison fail; never record again for one.
 *
 * GET /api/status isn't recorded, because it tells about the keys and the Telegram login of the machine.
 * Since 0.5.0 its `config` has gained `selection.from`, `scopeCheck` and, in `llm`, `proofreadModel`, `readerModel`,
 * `reconcilerModel`, `readerReasoningEffort` and `reconcilerReasoningEffort`.
 */

export interface AddedField {
  /** The route of the answers it applies to, e.g. '/api/runs/:id/posts'. Any query goes with it. */
  answers: string;
  /** Where in the body, e.g. 'posts[].flag' or 'run.stats.flag'; '[].flag' when the body is a list. */
  at: string;
  /** Why it was added, in a few words. */
  why: string;
}

/** Since tests/recorded/api/, made with the code of v0.3.1. */
export const ADDED_FIELDS: AddedField[] = [
  { answers: '/api/runs', at: 'runs[].collectionId', why: 'a run says what it made (#83)' },
  { answers: '/api/runs', at: 'runs[].selectionId', why: 'a run says what it made (#83)' },
  { answers: '/api/runs', at: 'runs[].analysisId', why: 'a run says what it made (#83)' },
  { answers: '/api/projects/:id', at: 'runs[].collectionId', why: 'a run says what it made (#83)' },
  { answers: '/api/projects/:id', at: 'runs[].selectionId', why: 'a run says what it made (#83)' },
  { answers: '/api/projects/:id', at: 'runs[].analysisId', why: 'a run says what it made (#83)' },
  { answers: '/api/runs/:id', at: 'run.collectionId', why: 'a run says what it made (#83)' },
  { answers: '/api/runs/:id', at: 'run.selectionId', why: 'a run says what it made (#83)' },
  { answers: '/api/runs/:id', at: 'run.analysisId', why: 'a run says what it made (#83)' },
  { answers: '/api/runs/:id/posts', at: 'posts[].comments', why: 'the number of comments of a post (#84)' },
  { answers: '/api/runs/:id/posts', at: 'posts[].reactions', why: 'the reactions of a post (#84)' },
  { answers: '/api/runs', at: 'runs[].kind', why: 'what a run did (#85)' },
  { answers: '/api/runs/:id', at: 'run.kind', why: 'what a run did (#85)' },
  { answers: '/api/projects/:id', at: 'runs[].kind', why: 'what a run did (#85)' },
  { answers: '/api/runs', at: 'runs[].deleted', why: 'what a run made was deleted (#90)' },
  { answers: '/api/runs/:id', at: 'run.deleted', why: 'what a run made was deleted (#90)' },
  { answers: '/api/projects/:id', at: 'runs[].deleted', why: 'what a run made was deleted (#90)' },
  { answers: '/api/settings', at: 'readerReasoningEffort', why: 'the readers have an effort of their own (#105)' },
  { answers: '/api/settings', at: 'source.readerReasoningEffort', why: 'the readers have an effort of their own (#105)' },
  { answers: '/api/settings', at: 'yaml.readerReasoningEffort', why: 'the readers have an effort of their own (#105)' },
  { answers: '/api/settings', at: 'reconcilerReasoningEffort', why: 'the reconciler has an effort of its own (#130)' },
  { answers: '/api/settings', at: 'source.reconcilerReasoningEffort', why: 'the reconciler has an effort of its own (#130)' },
  { answers: '/api/settings', at: 'yaml.reconcilerReasoningEffort', why: 'the reconciler has an effort of its own (#130)' },
];

/** Since tests/recorded/api-0.5.0/, made with the code of v0.5.0. */
export const ADDED_FIELDS_050: AddedField[] = [
  { answers: '/api/settings', at: 'readerReasoningEffort', why: 'the readers have an effort of their own (#105)' },
  { answers: '/api/settings', at: 'source.readerReasoningEffort', why: 'the readers have an effort of their own (#105)' },
  { answers: '/api/settings', at: 'yaml.readerReasoningEffort', why: 'the readers have an effort of their own (#105)' },
  { answers: '/api/settings', at: 'reconcilerReasoningEffort', why: 'the reconciler has an effort of its own (#130)' },
  { answers: '/api/settings', at: 'source.reconcilerReasoningEffort', why: 'the reconciler has an effort of its own (#130)' },
  { answers: '/api/settings', at: 'yaml.reconcilerReasoningEffort', why: 'the reconciler has an effort of its own (#130)' },
  { answers: '/api/collections/:id', at: 'collection.seeds', why: 'a collection says which seed channels it began with (#165)' },
  { answers: '/api/projects/:id/collections', at: 'collections[].seeds', why: 'a collection says which seed channels it began with (#165)' },
];

/**
 * A spelling of `limit` that the app answered when the recordings were made, and has refused since
 * (#80). The recordings hold the answers of then, so the recorder writes them in place of today's refusal.
 */
export interface RefusedLimit {
  /** As it stands in the url. */
  limit: string;
  /** What was answered then; `all` is every post of the run. */
  then: (all: unknown[]) => { status: number; body: unknown };
  why: string;
}

const noPosts = () => ({ status: 200, body: { posts: [] } });
const serverError = () => ({ status: 500, body: { error: 'datatype mismatch' } });

/** For both recordings. */
export const REFUSED_LIMITS: RefusedLimit[] = [
  { limit: '0', then: noPosts, why: 'gave no posts' },
  { limit: '', then: noPosts, why: 'counted as 0' },
  { limit: '-1', then: (all) => ({ status: 200, body: { posts: all } }), why: 'gave all posts' },
  { limit: '1.5', then: serverError, why: 'broke the server' },
  { limit: 'abc', then: serverError, why: 'broke the server' },
];

/** Whether an answer, by the url it is recorded under ('GET /api/runs/run_1?x=1'), is one of the entry's. */
function applies(field: AddedField, url: string): boolean {
  const parts = url.replace(/^GET /, '').split('?')[0]!.split('/');
  const route = field.answers.split('/');
  return route.length === parts.length && route.every((r, i) => r.startsWith(':') || r === parts[i]);
}

/**
 * Calls `found` on every object in `body` that has the field at the end of `path`. In a list, an
 * id that stands for an item written before is passed over.
 */
function each(body: unknown, path: string[], found: (holder: Record<string, unknown>, name: string) => void): void {
  const [step, ...rest] = path;
  if (step === undefined || body === null || typeof body !== 'object') return;
  const holder = body as Record<string, unknown>;
  const name = step.replace(/\[\]$/, '');
  if (name !== step) {
    const list = name === '' ? body : holder[name];
    if (Array.isArray(list)) for (const item of list) each(item, rest, found);
  } else if (rest.length > 0) each(holder[name], rest, found);
  else if (Object.hasOwn(holder, name)) found(holder, name);
}

/**
 * Takes the fields out of answers and puts the old answers where a limit is refused today, and says
 * which entries of either list were never used.
 */
export function takingOut(fields: AddedField[], refused: RefusedLimit[] = []) {
  const matched = new Set<AddedField | RefusedLimit>();
  return {
    /** For the answer to a `limit`: the one of then in place of today's refusal; any other limit's as it is. */
    asBefore<A extends { status?: number; body?: unknown }>(limit: string, answer: A, all: unknown[]): A {
      const entry = refused.find((r) => r.limit === limit);
      if (!entry) return answer;
      const sentence = (answer.body as { error?: unknown } | undefined)?.error;
      if (answer.status !== 400 || sentence !== '"limit" must be a whole number from 1.') {
        throw new Error(`limit=${limit} is listed as refused, but was answered ${answer.status} ${JSON.stringify(answer.body).slice(0, 200)}`);
      }
      matched.add(entry);
      return { ...answer, ...entry.then(all) };
    },
    /** The body without the added fields; the given one stays as it was. */
    takeOut(url: string, body: unknown): unknown {
      const here = fields.filter((f) => applies(f, url));
      if (here.length === 0 || body === undefined) return body;
      const copy: unknown = JSON.parse(JSON.stringify(body));
      for (const field of here) {
        each(copy, field.at.split('.'), (holder, name) => {
          delete holder[name];
          matched.add(field);
        });
      }
      return copy;
    },
    unmatched: (): (AddedField | RefusedLimit)[] => [...fields, ...refused].filter((f) => !matched.has(f)),
  };
}

export type TakingOut = ReturnType<typeof takingOut>;

/** The entries that name a field the recording has: it would be taken out, so never compared. */
export function recordedAlready(fields: AddedField[], recorded: Iterable<[url: string, body: unknown]>): AddedField[] {
  const list = takingOut(fields);
  for (const [url, body] of recorded) list.takeOut(url, body);
  const unmatched: unknown[] = list.unmatched();
  return fields.filter((f) => !unmatched.includes(f));
}
