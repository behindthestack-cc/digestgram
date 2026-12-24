// Deleting a project, from the list of projects and from its own page.

import React from 'react';
import { ApiError, api } from '../api';
import { Callout } from '../ui';
import { InUse } from './InUse';
import type { UsingJob } from '../../shared/deletion';

/** Asks, and deletes the project. `failed` gets what to show when it is still there; null while there is nothing to say. */
export async function deleteProject(
  project: { id: string; name: string },
  onDeleted: () => void,
  failed: (notice: React.ReactNode) => void,
): Promise<void> {
  if (!window.confirm(`Delete “${project.name}” with all its runs, collections, selections and digests?`)) return;
  failed(null);
  try {
    await api.deleteProject(project.id);
  } catch (err) {
    const inUse = err instanceof ApiError ? (err.body as { inUse?: UsingJob } | undefined)?.inUse : undefined;
    return failed(inUse ? <InUse job={inUse} /> : <Callout tone="bad">{(err as Error).message}</Callout>);
  }
  onDeleted();
}
