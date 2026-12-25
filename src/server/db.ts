// The database module's front: what the rest of the server imports. The parts are in ./db/.

import { getDb, newId, nowIso } from './sqlite.js';

export { getDb, newId, nowIso };
export { openDbForScript, openReadOnlyDb } from './sqlite.js';
export { DatabaseRefusal } from './db/refusal.js';
export { createProject, getProject, listProjects } from './projects.js';
export { planParts, savePartState } from './db/analysisParts.js';
export { analysisOfRun, analysisSnapshot, createAnalysis, createRunAnalysis, madeFromOfDigest, type AnalysisKind, type AnalysisStatus } from './db/analyses.js';
export {
  addEdge,
  collectionSnapshot,
  emptyChannelStats,
  insertPosts,
  listChannels,
  listEdges,
  noteReadEnded,
  readEndedOf,
  upsertChannel,
  type NewPost,
} from './db/collections.js';
export { deleteProject, whenCollectionGoes, whenSelectionGoes } from './db/deletion.js';
export { createDigest, deleteDigest, getDigest, listDigests } from './db/digests.js';
export { appendEvent, lastWalkEventAt, listEvents } from './db/events.js';
export { collectionStatus, PART_STATUSES, selectionStatus, withDatabaseToItself } from './db/parts.js';
export { listPosts, postTexts, postsInReadingOrder, type ReadPost } from './db/posts.js';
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
  runningRunIds,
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
