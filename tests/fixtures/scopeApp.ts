// The app with a made-up collection and a fake model gateway, for the tests of the check that starts
// by itself (#148). Import it first: it writes the config the app reads. `scopeApp(build)` takes the app of
// the test: `build` imports the routes it asks and returns `appOf` of them (tests/helpers/appOf.ts). The
// functions here ask no route.

import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { expect, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { claudeStandIn } from '../helpers/claudeStandIn.js';
import { channel, loadPipeline, patchedConfig, setWorld, waitForRun, type Pipeline, type World } from './bubble.js';

fs.writeFileSync(
  process.env.CONFIG_PATH!,
  patchedConfig([
    // A digest’s check waits for its button; the tests of #148 have it start by itself.
    ['automatic: false', 'automatic: true\n  automaticDigest: true'],
    ["readerModel: ''", 'readerModel: test/reader'],
    ["reconcilerModel: ''", 'reconcilerModel: test/reconciler'],
  ]),
);

export interface ScopeAsk {
  /** `chat`: for search words; `reader`: the second model. */
  kind: 'jev' | 'chat' | 'reader';
  /** The question for the posts of a Jev request of a check; '' of another request. */
  question: string;
  posts: string[];
}

export interface Gate {
  /** Every request of a check, in the order they came. */
  asks: ScopeAsk[];
  /** Holds every request until the returned function is called. */
  hold(): () => void;
  /** Requests whose question holds this text fail. */
  fails: string | null;
  /** The second model's requests are refused with this status, or find no connection. */
  readerStatus: number | 'not_connected' | null;
  /** What the second model's n-th request (from 1) costs, is refused with and waits for longer. */
  readerPlan: ((n: number) => { usd?: number; status?: number; waitMs?: number }) | null;
  /** Whether the second model says that a text matches; null: where it holds “[match]”, as Jev. */
  readerSays: ((text: string) => boolean) | null;
  /** Jev's requests of a check are refused with this status. */
  jevStatus: number | null;
  /** Jev says this of every post of a check; null: 0.9 where it holds “[match]”, else 0.1. */
  jevSays: number | null;
  /** The most Jev requests that were on their way at once. */
  atOnce: number;
  /** The same of the second model's requests. */
  readerAtOnce: number;
  reset(): void;
}

export interface ScopeApp {
  db: Pipeline['db'];
  app: FastifyInstance;
  gate: Gate;
  secrets: typeof import('../../src/server/secrets.js');
  call<T = any>(method: 'GET' | 'POST' | 'DELETE' | 'PATCH' | 'PUT', url: string, payload?: object): Promise<{ status: number; body: T & { error?: string } }>;
  /** Walks a new collection of `kept` posts that pass and `dropped` that don't. */
  walked(mix?: Partial<Mix>, settings?: Record<string, unknown>): Promise<{ selectionId: string; projectId: string }>;
  /** Waits until no check is running. */
  settled(): Promise<void>;
}

interface Mix {
  kept: number;
  matching: number;
  dropped: number;
  missed: number;
  /** How relevant Jev calls a post that is dropped. */
  droppedAs: number;
}

const WORDS = 'harbour wall winter fisherman pier storm repair council boat tide ferry market bridge quay dredger lamp rope net crane'.split(' ');
const words = (n: number) => Array.from({ length: 25 }, (_, i) => WORDS[createHash('sha256').update(`${n}.${i}`).digest()[0]! % WORDS.length]).join(' ');

let worlds = 0;
function world(mix: Mix): World {
  const seed = ++worlds;
  const posts = Array.from({ length: mix.kept + mix.dropped }, (_, i) => {
    const kept = i < mix.kept;
    const match = kept ? i < mix.matching : i - mix.kept < mix.missed;
    return { text: `${kept ? '' : `[rel=${mix.droppedAs}] `}${match ? '[match] ' : ''}Statement ${seed}-${i}: ${words(seed * 1000 + i)}.`, views: 1000 };
  });
  return { channels: { alpha: channel(`${seed}`, 'alpha', 'Alpha') }, similar: { alpha: [] }, posts: { alpha: posts } };
}

/**
 * Puts the second model of every check on the Claude subscription, where the gateway asks the stand-in for
 * Claude Code (claudeStandIn.ts). The only place that sets such a model: #176 refuses it in the config.
 */
export async function readerOnSubscription(): Promise<void> {
  const { getConfig } = await import('../../src/server/config.js');
  getConfig().scopeCheck.readerModel = 'claude-subscription/claude-sonnet-5-5';
}

/** The stand-in's answer to a request of the second model: about every post of it, that it doesn't match. */
export const NONE_MATCHES = { fixture: 'haiku', text: JSON.stringify(Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`p${i}`, false]))) };

/** How many posts the stand-in was asked about, in all its requests. */
export const postsSent = (claude: ReturnType<typeof claudeStandIn>): number =>
  claude.asked().reduce((n, call) => n + (JSON.parse(call.stdin) as unknown[]).length, 0);

export async function scopeApp(build: () => Promise<FastifyInstance>): Promise<ScopeApp> {
  const { db, llm, startRun } = await loadPipeline();
  const { getDb } = await import('../../src/server/sqlite.js');
  const app = await build();
  const secrets = await import('../../src/server/secrets.js');
  secrets.setSecret('llm.apiKey', 'sk-or-invented-test-key-000000000000');
  vi.spyOn(llm, 'listModels').mockResolvedValue({
    chat: ['test/reader', 'test/reconciler', 'deepseek/deepseek-v4.1-flash-1214'].map((id) => ({ id, name: id, contextLength: 100_000, promptPrice: 0.1, completionPrice: 0.4, description: '' })),
    decisions: [{ id: 'typesafe/jev-1.14', name: 'jev', contextLength: 100_000, promptPrice: 0.02, completionPrice: 0, description: '' }],
  });

  let held: Promise<void> | null = null;
  let underWay = 0;
  let reading = 0;
  const gate: Gate = {
    asks: [],
    fails: null,
    readerStatus: null,
    readerPlan: null,
    readerSays: null,
    jevStatus: null,
    jevSays: null,
    atOnce: 0,
    readerAtOnce: 0,
    hold() {
      let release!: () => void;
      held = new Promise<void>((r) => (release = r));
      return () => {
        held = null;
        release();
      };
    },
    reset() {
      this.asks = [];
      this.fails = null;
      this.readerStatus = null;
      this.readerPlan = null;
      this.readerSays = null;
      this.jevStatus = null;
      this.jevSays = null;
      this.atOnce = 0;
      this.readerAtOnce = 0;
      held = null;
    },
  };
  const walking = vi.mocked(llm.decide).getMockImplementation()!;
  vi.mocked(llm.decide).mockImplementation(async (opts: any) => {
    if (!Object.keys(opts.questions).some((k) => k.startsWith('help_'))) return walking(opts);
    gate.asks.push({ kind: 'jev', question: opts.state.post_question, posts: opts.state.posts.map((p: any) => p.text) });
    gate.atOnce = Math.max(gate.atOnce, ++underWay);
    await held;
    await new Promise((r) => setTimeout(r, 5));
    underWay--;
    if (gate.jevStatus) throw new llm.LlmError('refused on purpose', gate.jevStatus);
    if (gate.fails && opts.state.post_question.includes(gate.fails)) throw new Error('refused on purpose');
    const answers = Object.fromEntries(opts.state.posts.map((p: any) => [`help_${p.id}`, { type: 'noul', noul: gate.jevSays ?? (p.text.includes('[match]') ? 0.9 : 0.1) }]));
    return { answers, model: 'typesafe/jev-1.14', usage: { inputTokens: 400, outputTokens: 10, costUsd: 0.0001 } };
  });
  const writing = vi.mocked(llm.chat).getMockImplementation()!;
  const gateway = await vi.importActual<typeof import('../../src/server/llm.js')>('../../src/server/llm.js');
  vi.spyOn(llm, 'chat').mockImplementation(async (opts: any) => {
    if (opts.model.startsWith('claude-subscription/')) return gateway.chat(opts);
    // A digest is written and read as in every test.
    if (opts.model === 'test/writer' || opts.model === 'test/filter' || String(opts.system).startsWith('You are the filtering editor')) return writing(opts);
    if (String(opts.system).includes('a first filter was not sure about')) {
      gate.asks.push({ kind: 'reader', question: '', posts: [] });
      gate.readerAtOnce = Math.max(gate.readerAtOnce, ++reading);
      const planned = gate.readerPlan?.(gate.asks.filter((a) => a.kind === 'reader').length) ?? {};
      await held;
      await new Promise((r) => setTimeout(r, 5 + (planned.waitMs ?? 0)));
      reading--;
      const status = planned.status ?? gate.readerStatus;
      if (status === 'not_connected') throw new llm.LlmError('OpenRouter wasn’t reached', undefined, undefined, 'not_connected');
      if (status) throw new llm.LlmError('The account has no credit', status);
      const says = gate.readerSays ?? ((text: string) => text.includes('[match]'));
      const verdicts = Object.fromEntries((JSON.parse(opts.user) as { id: string; text: string }[]).map((p) => [p.id, says(p.text)]));
      return { text: JSON.stringify(verdicts), usage: { inputTokens: 100, outputTokens: 20, costUsd: planned.usd ?? 0.0001 }, model: opts.model } as never;
    }
    // The readers of a question find nothing here.
    const forWords = String(opts.system).includes('search words');
    if (forWords) {
      gate.asks.push({ kind: 'chat', question: '', posts: [] });
      await held;
    }
    const content = forWords ? '{"words":["harbour"]}' : '{"findings":[]}';
    return { text: content, usage: { inputTokens: 100, outputTokens: 20, costUsd: 0.0001 }, model: 'test/reader' } as never;
  });

  const call: ScopeApp['call'] = async (method, url, payload) => {
    const res = await app.inject({ method, url, payload });
    return { status: res.statusCode, body: res.json() };
  };

  let projects = 0;
  return {
    db,
    app,
    gate,
    secrets,
    call,
    async walked(mix = {}, settings = {}) {
      setWorld(world({ kept: 70, matching: 66, dropped: 40, missed: 2, droppedAs: 0.05, ...mix }));
      const project = db.createProject({
        name: `Harbour ${++projects}`,
        brief: { description: 'd', answers: [], keywords: [], topicStatement: 'harbour life', coverage: ['walls'], sections: ['What happened'], sourceNote: '', filterRules: [] },
        seeds: [{ tgId: `${worlds}`, username: 'alpha', title: 'Alpha', participants: 50_000 }],
        settings: { depth: 1, lookbackHours: 720, postsPerChannel: 400, maxChannelsTotal: 5, maxSimilarPerChannel: 5, language: 'en', thenRun: 'nothing', ...settings },
      });
      const run = await waitForRun(db, (await startRun(project.id)).runId, 60_000);
      expect(run.status, run.error ?? '').toBe('done');
      return { selectionId: run.selectionId!, projectId: project.id };
    },
    async settled() {
      for (let i = 0; i < 600; i++) {
        // A run's check may not have started yet.
        const waiting = getDb().prepare('SELECT 1 FROM checks_of_runs WHERE check_id IS NULL AND why IS NULL').get();
        if (!waiting && !db.listRuns().some((r) => r.status === 'running')) return;
        await new Promise((r) => setTimeout(r, 10));
      }
      throw new Error('runs did not end');
    },
  };
}
