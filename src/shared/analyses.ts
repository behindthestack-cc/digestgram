// What the pages ask about analyses.

import type { AnalysisSnapshot } from '../server/snapshot.js';
import type { PartState } from './collections.js';
import type { Id } from './types.js';
import type { MadeFromIt } from './madeFrom.js';

/** The selection a digest was made from, and what shaped it. */
export interface MadeFrom {
  selection: { id: Id; name: string | null; runId: Id | null; status: PartState; createdAt: string; collectionId: Id };
  /** Null when nothing was kept about how the digest was made. */
  snapshot: AnalysisSnapshot | null;
  /** The questions asked about only the posts it cites (#113); absent when there are none. */
  madeFromIt?: MadeFromIt[];
}
