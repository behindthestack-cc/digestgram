// What the second question of a project's next run costs: the same estimate as that of any new
// selection, for the posts of its last run, or for made-up posts of the longest text Jev reads.

import { getConfig } from './config.js';
import * as db from './db.js';
import { planRun, type RunPlan } from './pipeline/runPlan.js';
import { estimateAsk, jevPrice } from './selections/estimate.js';
import type { PostToAsk } from './selections/plan.js';
import type { WalkTopicCost } from '../shared/walkTopic.js';
import type { Id, Project } from '../shared/types.js';

const POSTS_WITHOUT_A_RUN = 1000;

/** The posts the last finished walk of the project would have been asked about again. */
function lastRunPosts(projectId: Id): { posts: PostToAsk[]; collectionId: Id; runAt: string } | null {
  for (const run of db.listRuns(projectId)) {
    if (run.kind !== 'walk' || run.status !== 'done' || !run.collectionId) continue;
    const texts = db.postTexts(run.collectionId);
    // Its two selections went through the same prefilter, so either one will do if the other was deleted.
    const posts = [run.selectionId, run.stats.walkTopic?.selectionId]
      .map((id) => (id ? db.selectionPostRows(id).filter((r) => r.prefilter === 'keep') : []))
      .find((rows) => rows.length > 0)
      ?.map((r) => ({ key: String(r.postId), postId: r.postId, ...texts.get(r.postId)! }));
    if (posts) return { posts, collectionId: run.collectionId, runAt: run.createdAt };
  }
  return null;
}

const longestPosts = ({ jev }: RunPlan): PostToAsk[] =>
  Array.from({ length: POSTS_WITHOUT_A_RUN }, (_, i) => ({
    key: String(i),
    postId: i,
    channel: 'channel',
    text: 'a'.repeat(jev.maxCharsPerPost),
  }));

/** Null when the next run asks Jev only once. */
export async function walkTopicCost(project: Project): Promise<WalkTopicCost | null> {
  const plan = planRun(project, project.settings.lookbackHours, getConfig(), Date.now());
  if (!plan.walkQuestion.own) return null;
  const price = await jevPrice(plan.jev.model);
  const last = lastRunPosts(project.id);
  const toAsk = last?.posts ?? longestPosts(plan);
  const { costUsd } = estimateAsk(
    { collectionId: last?.collectionId ?? '' },
    { toAsk, brief: plan.brief, jev: plan.jev, reused: 0, refusedBefore: 0, why: null },
    price,
  );
  const figure = { model: plan.jev.model, posts: toAsk.length, costUsd };
  return last
    ? { ...figure, basis: 'last_run', runAt: last.runAt }
    : { ...figure, basis: 'longest_posts', charsPerPost: plan.jev.maxCharsPerPost };
}
