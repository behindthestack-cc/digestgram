// What a project's checks are made with (#148): its own values where it has them, the app's else.

import * as db from '../db.js';
import { CHECK_LIMIT_USD, DEFAULT_LIMITS, type ScopeLimits } from '../../shared/scopeCheck.js';
import type { ProjectScopeSettings } from '../../shared/scopeSettings.js';
import type { Id } from '../../shared/types.js';
import { readerSettings } from './reading.js';
import type { ReaderSettings } from '../pipeline/secondReader.js';

export interface ScopeValues {
  own: ProjectScopeSettings;
  /** The borders between the results. */
  limits: ScopeLimits;
  /** The most a check may cost. */
  limitUsd: number;
  /** The stronger model and how it reads; null when none does. */
  reader: ReaderSettings | null;
}

export function scopeValues(projectId: Id): ScopeValues {
  const own = db.getProject(projectId)?.settings.scopeCheck ?? {};
  const { fitsShare, mayMissShare, tooLittle, limitUsd, readerModel } = own;
  return {
    own,
    limits: {
      fitsShare: fitsShare ?? DEFAULT_LIMITS.fitsShare,
      mayMissShare: mayMissShare ?? DEFAULT_LIMITS.mayMissShare,
      tooLittle: tooLittle ?? DEFAULT_LIMITS.tooLittle,
    },
    limitUsd: limitUsd ?? CHECK_LIMIT_USD,
    reader: readerSettings(readerModel),
  };
}
