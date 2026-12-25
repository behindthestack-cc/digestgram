// What a scope check reads of a selection that costs time, kept in memory (#148): its posts in their
// groups. A selection's posts and verdicts don't change once it is made, so they are read and sorted
// once, however often a pause in typing asks. `warm` does the first reading in slices, so that the
// server goes on answering.

import { setImmediate } from 'node:timers/promises';
import { randomInt } from 'node:crypto';
import * as db from '../db.js';
import { postsOfSelection } from '../db/scopeChecks.js';
import { jevSettings } from '../pipeline/jev.js';
import { getConfig } from '../config.js';
import { MAX_DRAW } from '../../shared/trials.js';
import { calibration } from '../selections/estimate.js';
import type { Id } from '../../shared/types.js';
import { drawOrder } from './draw.js';
import { groupsOf, type Groups } from './groups.js';
import { postCost } from './postCost.js';
import { postTokens } from './reading.js';
import { allPosts } from './search.js';

/** How many selections are kept at once. */
const KEPT = 3;
/** Posts worked on before other requests get their turn. */
const SLICE = 500;

export interface Facts {
  groups: Groups;
  /** The draw of every estimate for a question not yet checked: any draw costs about the same. */
  seed: number;
}

const kept = new Map<Id, Facts>();
const warming = new Map<Id, Promise<void>>();

db.whenSelectionGoes((id) => kept.delete(id));

export function factsOf(selectionId: Id): Facts {
  const has = kept.get(selectionId);
  if (has) return has;
  const facts = { groups: groupsOf(postsOfSelection(selectionId)), seed: randomInt(1, MAX_DRAW) };
  keep(selectionId, facts);
  return facts;
}

function keep(selectionId: Id, facts: Facts): void {
  kept.set(selectionId, facts);
  if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
}

/** Reads and works through a selection's posts in slices, once, however many ask at the same time. */
export function warm(selectionId: Id): Promise<void> {
  if (kept.has(selectionId)) return Promise.resolve();
  let running = warming.get(selectionId);
  if (!running) {
    running = slices(selectionId).finally(() => warming.delete(selectionId));
    warming.set(selectionId, running);
  }
  return running;
}

async function slices(selectionId: Id): Promise<void> {
  await setImmediate();
  const selection = db.selectionRecord(selectionId);
  if (!selection || selection.status === 'being_made') return;
  const facts = factsOf(selectionId);
  const cfg = jevSettings(getConfig());
  const posts = [...facts.groups.selected, ...facts.groups.leftOut];
  for (let i = 0; i < posts.length; i += SLICE) {
    await setImmediate();
    for (const post of posts.slice(i, i + SLICE)) {
      postCost(post, cfg);
      postTokens(post);
    }
  }
  await setImmediate();
  calibration(selection.collectionId);
  for (const [group, list] of [['selected', facts.groups.selected], ['left_out', facts.groups.leftOut], ['piece', allPosts(facts.groups)]] as const) {
    await setImmediate();
    drawOrder(list, facts.seed, group);
  }
}
