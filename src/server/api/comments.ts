// The routes of the comments: starting a fetch for a selection, and reading what was fetched.

import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getConfig } from '../config.js';
import * as db from '../db.js';
import { candidates, commentPage, commentSetsOfSelection, commentSetView, keptPosts } from '../db/comments.js';
import { estimate } from '../comments/estimate.js';
import { reliabilityOf } from '../comments/reliability.js';
import { askedWith } from '../db/commentAnswers.js';
import { startCommentFetch } from '../comments/job.js';
import { questionsOfSet, rememberedQuestions } from '../db/commentQuestions.js';
import { checkQuestions, type QuestionDraft } from '../../shared/commentQuestions.js';
import { SHOWN_BY, type CommentChoice, type CommentSetsOfSelection, type ShownBy } from '../../shared/comments.js';
import type { Id } from '../../shared/types.js';
import { fail } from './shared.js';

const count = (what: string) => z.number(`${what} is a whole number.`).int(`${what} is a whole number.`).min(1, `${what} is at least 1.`);

/** A question of the user as a body sends it; its words and limits are checked by `checkQuestions`. */
export const questionBody = z.object({
  kind: z.enum(['yesno', 'choice'], 'A question is “yesno” or “choice”.'),
  words: z.string('A question needs words.'),
  options: z.array(z.string('An option is words.')).max(100, 'Too many options.').default([]),
}, 'A question has a kind and words.');

/** The questions as they are kept, or what is wrong with them as the message of the body. */
const questionList = z
  .array(questionBody)
  .max(100, 'Too many questions.')
  .transform((drafts, ctx): QuestionDraft[] => {
    const checked = checkQuestions(drafts);
    if ('questions' in checked) return checked.questions;
    ctx.addIssue({ code: 'custom', message: checked.error });
    return z.NEVER;
  });

export const startBody = z
  .looseObject({
    choose: z.enum(['spread', 'newest', 'most'], 'Choose spread, newest or most.').default('spread'),
    share: count('The share').max(100, 'A share is at most 100 per cent.').nullable().default(null),
    posts: z.enum(['all', 'most', 'marked']).default('all'),
    most: count('The number of posts').optional(),
    marked: z.array(z.number().int()).optional(),
    perPost: count('The limit per post').optional(),
    total: count('The limit for the whole fetch').optional(),
    questions: questionList.optional(),
  })
  .refine((b) => b.posts !== 'most' || b.most !== undefined, 'How many posts with the most comments?')
  .refine((b) => b.posts !== 'marked' || (b.marked?.length ?? 0) > 0, 'Mark at least one post.');

/** What was asked for, with the config's limits where none were given. */
export function choiceOf(body: z.infer<typeof startBody>): CommentChoice {
  const { perPost, total } = getConfig().comments;
  return { ...body, perPost: body.perPost ?? perPost, total: body.total ?? total };
}

/** Whether a list can be asked for by this: a number of the app's questions, or of one of the set's. */
function isShownBy(setId: Id, show: string): boolean {
  if ((SHOWN_BY as readonly string[]).includes(show)) return true;
  return questionsOfSet(setId).some((q) => [...q.values.map((v) => v.key), 'without'].some((value) => show === `q:${q.id}:${value}`));
}

export function registerComments(app: FastifyInstance): void {
  app.post('/api/selections/:id/comments', async (req, reply) => {
    const body = startBody.safeParse(req.body ?? {});
    if (!body.success) return fail(reply, body.error.issues[0]!.message);
    const res = await startCommentFetch((req.params as { id: Id }).id, choiceOf(body.data));
    if (!res.ok) return fail(reply, res.error, res.status);
    return reply.code(202).send({ runId: res.runId, commentSetId: res.commentSetId });
  });

  /** What a fetch with these settings would take. Nothing is asked of Telegram. */
  app.post('/api/selections/:id/comments/estimate', async (req, reply) => {
    const { id } = req.params as { id: Id };
    if (!db.selectionRecord(id)) return fail(reply, 'Selection not found.', 404);
    const body = startBody.safeParse(req.body ?? {});
    if (!body.success) return fail(reply, body.error.issues[0]!.message);
    return reply.send(estimate(keptPosts(id), choiceOf(body.data), getConfig().telegram.maxRequestsPerSecond));
  });

  app.get('/api/selections/:id/comments', async (req, reply) => {
    const { id } = req.params as { id: Id };
    if (!db.selectionRecord(id)) return fail(reply, 'Selection not found.', 404);
    const { perPost, total } = getConfig().comments;
    const answer: CommentSetsOfSelection = { sets: commentSetsOfSelection(id), defaults: { perPost, total }, questions: rememberedQuestions(id) };
    return reply.send(answer);
  });

  /** The posts that can be marked for a fetch. */
  app.get('/api/selections/:id/comments/posts', async (req, reply) => {
    const { id } = req.params as { id: Id };
    if (!db.selectionRecord(id)) return fail(reply, 'Selection not found.', 404);
    return reply.send({ posts: candidates(id) });
  });

  app.get('/api/comments/:id', async (req, reply) => {
    const found = commentSetView((req.params as { id: Id }).id);
    if (!found) return fail(reply, 'Comment set not found.', 404);
    const { languages, ...set } = found;
    // The set's page asks every two seconds while a run goes, and most answers hold nothing new: the
    // browser keeps the last one and is told that it still stands.
    // Tried only as far as the model and the wording of the answers that are there, as the export says it.
    const asked = askedWith(set.id).filter((a) => !a.own);
    const body = JSON.stringify({ set: { ...set, reliability: reliabilityOf(languages, asked) } });
    const tag = `W/"${createHash('sha256').update(body).digest('base64url')}"`;
    reply.header('etag', tag).header('cache-control', 'no-cache');
    if (req.headers['if-none-match'] === tag) return reply.code(304).send();
    return reply.type('application/json; charset=utf-8').send(body);
  });

  app.get('/api/comments/:id/posts/:postId', async (req, reply) => {
    const { id, postId } = req.params as { id: Id; postId: string };
    const before = (req.query as { before?: string }).before;
    const from = before === undefined ? null : Number(before);
    if (from !== null && !Number.isSafeInteger(from)) return fail(reply, 'before is a comment id.');
    const show = (req.query as { show?: string }).show;
    if (show !== undefined && !isShownBy(id, show)) return fail(reply, `show is one of ${SHOWN_BY.join(', ')}, or q:<question>:<value>.`);
    const page = commentPage(id, Number(postId), from, (show as ShownBy | undefined) ?? null);
    if (!page) return fail(reply, 'This comment set has no such post.', 404);
    return reply.send(page);
  });
}
