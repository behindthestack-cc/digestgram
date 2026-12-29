// The database module's front: what the rest of the server imports. The parts are in ./db/.

import { getDb, newId, nowIso } from './sqlite.js';

export { getDb, newId, nowIso };
export { closeDbForGood, openDbForScript, openedReadOnly, openReadOnlyDb } from './sqlite.js';
export { DatabaseRefusal } from './db/refusal.js';
export { createProject, getProject, listProjects } from './db/projects.js';
export { planParts, savePartState } from './db/analysisParts.js';
export { analysisOfRun, analysisSnapshot, createAnalysis, createRunAnalysis, madeFromOfDigest, type AnalysisKind, type AnalysisStatus } from './db/analyses.js';
export {
  addEdge,
  collectionSnapshot,
  emptyChannelStats,
  insertPosts,
  listChannels,
  listEdges,
  readEndedOf,
  upsertChannel,
  type NewPost,
} from './db/collections.js';
export { deleteProject, whenCollectionGoes, whenSelectionGoes, whenTextsGo } from './db/deletion.js';
export { createDigest, deleteDigest, getDigest, listDigests } from './db/digests.js';
export { appendEvent, lastWalkEventAt, listEvents } from './db/events.js';
export { collectionStatus, PART_STATUSES, selectionStatus } from './db/parts.js';
export { postTexts, postsInReadingOrder, type ReadPost } from './db/posts.js';
export { listPosts } from './db/selectionPosts.js';
export {
  collectionOfRun,
  createCriteriaSelection,
  createDigestRun,
  createRun,
  createSelectionRun,
  emptyStats,
  finishWalk,
  getRun,
  listRuns,
  listWalks,
  secondsPerJevRequest,
  selectionOfRun,
  updateRun,
  walkFinishedAt,
  walkOfCollection,
  type RunSnapshots,
} from './db/runs.js';
export {
  createSelection,
  finishSelection,
  insertSelectionPosts,
  selectionIdsOfCollection,
  setJevVerdictsOfPosts,
  selectionPostRows,
  selectionRecord,
  selectionSnapshot,
  setJevVerdict,
  setLlmVerdict,
  setPrefilterVerdict,
  type SelectionPostRow,
} from './db/selections.js';
export { getSetting, setSetting } from './db/settings.js';
export * from './db/readings.js';
