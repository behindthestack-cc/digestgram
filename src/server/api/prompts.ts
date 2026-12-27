// The routes of the saved and the supplied prompts (#111).

import type { FastifyInstance, FastifyReply } from 'fastify';
import { deletePrompt, insertPrompt, storedPrompt, updatePrompt, usesOfPrompt, type StoredPrompt } from '../db/prompts.js';
import { formDefaults } from '../questions/formDefaults.js';
import { parseQuestion, visible } from '../questions/request.js';
import {
  allPrompts,
  copiedFromOf,
  differencesOf,
  isNameTaken,
  promptById,
  toStore,
  valuesToStore,
} from '../questions/prompts.js';
import { SUPPLIED } from '../questions/supplied.js';
import { MAX_PROMPT_NAME, type ListedPrompt, type PromptPage, type PromptValues } from '../../shared/prompts.js';
import { fail } from '../http/fail.js';
import { DIGEST_WORDING } from '../pipeline/digest.js';
import { SUPPLIED_DIGEST } from '../../shared/digestLength.js';

const TAKEN = 'Another prompt already has this name.';
const SUPPLIED_FIXED = 'A supplied prompt can’t be changed. Make a copy and change that.';
const MISSING = 'This prompt doesn’t exist any more.';

interface Body {
  name?: unknown;
  values?: unknown;
  fromAnalysis?: unknown;
  copyOf?: unknown;
}

const nameRule = visible('The name', MAX_PROMPT_NAME);

/** The name of a request, checked; null when the reply said why not. */
function checkedName(reply: FastifyReply, name: unknown, but?: string): string | null {
  const parsed = nameRule.safeParse(name);
  if (parsed.success && !isNameTaken(parsed.data, but)) return parsed.data;
  fail(reply, parsed.success ? TAKEN : parsed.error.issues[0]!.message, parsed.success ? 409 : 400);
  return null;
}

/** The values of a request with the form's limits, what is left at the default taken out. */
function checkedValues(values: unknown): { ok: true; values: PromptValues; copiedFrom: StoredPrompt['copiedFrom'] } | { ok: false; error: string } {
  const parsed = parseQuestion(values);
  if (!parsed.ok) return parsed;
  const { basedOn, ...rest } = parsed.question;
  return { ok: true, values: toStore(rest), copiedFrom: copiedFromOf(basedOn) };
}

export function registerPrompts(app: FastifyInstance): void {
  app.get('/api/prompts', async (_req, reply) =>
    reply.send({
      prompts: allPrompts().map((p): ListedPrompt => ({ ...p, uses: usesOfPrompt(p.id).length })),
      // Supplied too, but it is no question: it is started as a digest of a selection (#112).
      digest: { ...SUPPLIED_DIGEST, wording: DIGEST_WORDING },
    }),
  );

  app.get('/api/prompts/:id', async (req, reply) => {
    const prompt = promptById((req.params as { id: string }).id);
    if (!prompt) return fail(reply, MISSING, 404);
    return reply.send({ prompt, differences: differencesOf(prompt), uses: usesOfPrompt(prompt.id), defaults: formDefaults('') } satisfies PromptPage);
  });

  app.post('/api/prompts', async (req, reply) => {
    const body = (req.body ?? {}) as Body;
    const name = checkedName(reply, body.name);
    if (name === null) return reply;
    let made: { values: PromptValues; copiedFrom: StoredPrompt['copiedFrom'] };
    if (typeof body.copyOf === 'string') {
      const original = promptById(body.copyOf);
      if (!original) return fail(reply, MISSING, 404);
      made = { values: original.values, copiedFrom: copiedFromOf({ prompt: original.id }) };
    } else if (typeof body.fromAnalysis === 'string') {
      const values = valuesToStore(body.fromAnalysis);
      if (!values) return fail(reply, 'Analysis not found.', 404);
      made = { values, copiedFrom: copiedFromOf({ analysis: body.fromAnalysis }) };
    } else {
      const checked = checkedValues(body.values);
      if (!checked.ok) return fail(reply, checked.error);
      made = checked;
    }
    const id = insertPrompt(name, made.values, made.copiedFrom);
    return reply.code(201).send({ prompt: promptById(id)! });
  });

  /** A field that is given replaces the stored one as a whole (ADR 0001). */
  app.patch('/api/prompts/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (SUPPLIED.some((s) => s.id === id)) return fail(reply, SUPPLIED_FIXED);
    const stored = storedPrompt(id);
    if (!stored) return fail(reply, MISSING, 404);
    const body = (req.body ?? {}) as Body;
    const name = body.name === undefined ? stored.name : checkedName(reply, body.name, id);
    if (name === null) return reply;
    let values = stored.values;
    if (body.values !== undefined) {
      const checked = checkedValues(body.values);
      if (!checked.ok) return fail(reply, checked.error);
      values = checked.values;
    }
    updatePrompt(id, { name, values, copiedFrom: stored.copiedFrom });
    return reply.send({ prompt: promptById(id)! });
  });

  /** Back to the supplied original as it is worded now. The name stays. */
  app.post('/api/prompts/:id/original', async (req, reply) => {
    const { id } = req.params as { id: string };
    const stored = storedPrompt(id);
    if (!stored) return fail(reply, MISSING, 404);
    const original = SUPPLIED.find((s) => s.id === stored.copiedFrom?.id);
    if (!original) return fail(reply, 'This prompt was not copied from a supplied one.');
    updatePrompt(id, { name: stored.name, values: promptById(original.id)!.values, copiedFrom: { id: original.id, wording: original.wording } });
    return reply.send({ prompt: promptById(id)! });
  });

  app.delete('/api/prompts/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (SUPPLIED.some((s) => s.id === id)) return fail(reply, SUPPLIED_FIXED);
    if (!storedPrompt(id)) return fail(reply, MISSING, 404);
    deletePrompt(id);
    return reply.send({ ok: true });
  });
}
