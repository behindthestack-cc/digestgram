// A Telegram whose posts keep their numbers and dates while the test edits, adds and removes some, and
// a log of what was asked of whom, for the tests of refreshing (#161). Beside the routes of refreshApp.ts,
// `walk` asks that of startRun, and without a project those of projects, as `portProject` does. `ask`,
// `analysis` and `findings` ask those of questions, `preview` and `goOn` those of refresh, and `remove`
// those of deletion. A test names those of the functions it uses in `asks`.
import { beforeAll, beforeEach, expect, vi } from 'vitest';
import { waitForRun } from '../fixtures/bubble.js';
import { app, call, db, llm, settled, tg, type Finding } from './refreshApp.js';
import { getDb } from '../../src/server/sqlite.js';
import type { RefreshPreview, RefreshView } from '../../src/shared/refresh.js';
import type { AnalysisView } from '../../src/shared/questions.js';

export interface Message {
  id: number;
  text: string;
  /** Unix seconds. */
  date: number;
  /** A service message: no post, but it counts towards the limit of a reading. */
  service?: true;
}

export interface Channel {
  tgId: string;
  username: string | null;
  title: string;
  posts: Message[];
  similar: string[];
}

export const telegram: {
  channels: Channel[];
  asked: string[];
  /** A lower limit of messages than the walk asks for, such as one the user had set then. */
  cap?: number;
  /** Channels whose posts can't be read now, by username. */
  closed?: string[];
  /** Called while a channel is read, before its posts are answered. */
  during?: (username: string) => void | Promise<void>;
} = { channels: [], asked: [] };
/** The texts given to Jev, and those given to the readers of a question. */
export const jev: { texts: string[] } = { texts: [] };
export const readers: { texts: string[] } = { texts: [] };

const THINGS = ['cranes', 'ferries', 'salmon', 'timber', 'lighthouse', 'customs', 'dredging', 'icebreaker', 'warehouse', 'pilot boats', 'shipyard', 'tide tables'];
/** A text for each number; twelve in a row are different enough that none looks like a copy of another. */
export const report = (n: number) =>
  `Report ${n}: the ${THINGS[n % 12]} of the port were discussed by ${THINGS[(n * 5 + 3) % 12]} people who want ${THINGS[(n * 7 + 1) % 12]} number ${n * 137} moved elsewhere.`;

const HOUR = 3600;
export const message = (id: number, text: string, hoursAgo = id): Message => ({ id, text, date: Math.floor(Date.now() / 1000) - hoursAgo * HOUR });

/** Two channels: five posts in the seed, three in the one found through it. */
export function port(): Channel[] {
  return [
    { tgId: '11', username: 'alpha', title: 'Alpha', similar: ['beta'], posts: [1, 2, 3, 4, 5].map((n) => message(n, report(n))) },
    { tgId: '12', username: 'beta', title: 'Beta', similar: [], posts: [1, 2, 3].map((n) => message(n, report(n + 5))) },
  ];
}

const resolved = (c: Channel) => ({ tgId: c.tgId, username: c.username, title: c.title, participants: 5000, verified: false, about: c.title, entity: { id: c.tgId } });
const byId = (id: string) => telegram.channels.find((c) => c.tgId === id)!;

beforeAll(() => {
  vi.mocked(tg.resolveChannel).mockImplementation(async (name: string) => {
    telegram.asked.push(`resolve ${name}`);
    const found = telegram.channels.find((c) => c.username === name.replace(/^@/, ''));
    if (!found) throw new tg.TelegramError(`No public channel named @${name}.`, 'USERNAME_NOT_OCCUPIED');
    return resolved(found) as never;
  });
  vi.mocked(tg.similarChannels).mockImplementation(async (c, limit) => {
    telegram.asked.push(`similar ${c.username}`);
    return byId(c.tgId).similar.slice(0, limit).map((name) => resolved(telegram.channels.find((x) => x.username === name)!)) as never;
  });
  // As the real fetchPosts: the newest messages first, service messages use up the limit, and it says
  // whether it got to the start of the window or the first post, or was cut.
  vi.mocked(tg.fetchPosts).mockImplementation(async (c, { limit: asked, sinceUnix }) => {
    telegram.asked.push(`posts ${c.username}`);
    const limit = Math.min(asked, telegram.cap ?? asked);
    if (telegram.closed?.includes(c.username!)) throw new Error('CHANNEL_PRIVATE');
    const posts: object[] = [];
    let messages = 0;
    let windowDone = false;
    const all = [...byId(c.tgId).posts].sort((a, b) => b.id - a.id);
    for (const p of all.slice(0, limit)) {
      messages++;
      if (p.service) continue;
      if (p.date < sinceUnix) {
        windowDone = true;
        break;
      }
      posts.push({ channelTgId: c.tgId, msgId: p.id, date: p.date, text: p.text, views: 100, forwards: 0, comments: 1, isForward: false, hasMedia: false, links: [] });
    }
    await telegram.during?.(c.username!);
    return Object.assign(posts, { reach: windowDone || messages < limit ? 'whole' : 'cut' }) as never;
  });
  const chat = vi.mocked(llm.chat).getMockImplementation()!;
  vi.mocked(llm.chat).mockImplementation(async (o) => {
    if (o.model === 'test/reader' && !o.system?.startsWith('You are the filtering editor')) {
      readers.texts.push(...(JSON.parse(o.user) as { posts: { text: string }[] }).posts.map((p) => p.text));
    }
    return chat(o);
  });
  const decide = vi.mocked(llm.decide).getMockImplementation()!;
  vi.mocked(llm.decide).mockImplementation(async (o) => {
    jev.texts.push(...((o.state as { posts?: { text: string }[] }).posts ?? []).map((p) => p.text));
    return decide(o);
  });
});

export function forget(): void {
  telegram.asked = [];
  jev.texts = [];
  readers.texts = [];
}

beforeEach(() => {
  telegram.channels = port();
  delete telegram.cap;
  delete telegram.closed;
  delete telegram.during;
  forget();
});

export const ended = (runId: string) => waitForRun(db, runId);

/** Sends what starts a job, waits for it, and gives the answer with the finished run. */
export async function job<T = Record<string, string>>(url: string, body: object = {}) {
  const res = await call<T & { runId: string }>('POST', url, body);
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  const run = await ended(res.body.runId);
  expect(run.status, run.error ?? '').toBe('done');
  return { ...res.body, run };
}

export async function portProject(settings: object = {}) {
  const { status, body } = await call<{ project: { id: string } }>('POST', '/api/projects', {
    name: 'Port news',
    brief: { description: 'd', answers: [], keywords: [], topicStatement: 'harbour life', coverage: ['the quay'], sections: ['What happened'], sourceNote: '', filterRules: [] },
    seeds: [{ tgId: '11', username: 'alpha', title: 'Alpha', participants: 5000 }],
    settings: { depth: 1, lookbackHours: 720, postsPerChannel: 100, maxChannelsTotal: 9, maxSimilarPerChannel: 5, language: 'en', ...settings },
  });
  expect(status, JSON.stringify(body)).toBeLessThan(300);
  return body.project.id;
}

export async function walk(projectId?: string, thenRun = 'nothing') {
  const id = projectId ?? (await portProject());
  const { run } = await job(`/api/projects/${id}/runs`, { thenRun });
  return { projectId: id, collectionId: run.collectionId!, selectionId: run.selectionId!, run };
}

export const QUESTION = { question: 'What is said about the harbour?', columns: [] };
export const ask = async (selectionId: string, body: object = QUESTION) => (await job<{ analysisId: string }>(`/api/selections/${selectionId}/analyses`, body)).analysisId;

export const preview = async (collectionId: string, choice: object = {}) => {
  const { status, body } = await call<RefreshPreview>('POST', `/api/collections/${collectionId}/refresh/preview`, choice);
  expect(status, JSON.stringify(body)).toBe(200);
  return body;
};
export const goOn = async (view: RefreshView, body: object = {}) => {
  const res = await call('POST', `/api/refreshes/${view.id}/go-on`, body);
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  return settled(view.id);
};

export const analysis = async (id: string) => (await call<{ analysis: AnalysisView }>('GET', `/api/analyses/${id}`)).body.analysis;
export const findings = async (id: string) => (await call<{ findings: (Finding & { postId: number | null })[] }>('GET', `/api/analyses/${id}/findings`)).body.findings;

/** Deletes it as the page does, after the list of what goes. */
export async function remove(what: 'collections' | 'selections' | 'analyses' | 'projects', id: string) {
  const { body } = await call<{ token: string }>('GET', `/api/${what}/${id}/deletion`);
  const res = await app.inject({ method: 'DELETE', url: `/api/${what}/${id}`, payload: { token: body.token } });
  expect(res.statusCode, res.body).toBeLessThan(300);
}

/** Rows of the database. */
export const rows = <T = Record<string, unknown>>(sql: string, ...values: string[]) => getDb().prepare(sql).all(...values) as T[];
/** What an item of a line is the refresh of. */
export const lineOf = (kind: 'collection' | 'selection' | 'analysis', id: string) =>
  rows<{ of_id: string }>(`SELECT of_id FROM refresh_lines WHERE ${kind}_id = ?`, id)[0]?.of_id;
