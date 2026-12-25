// A digest of a refreshed collection has no findings to compare (#164): it leads to what changed in the posts.

import React, { useEffect, useState } from 'react';
import { newsApi } from './api';
import { DIGEST_NOT_COMPARED } from '../../shared/findingNews';

export function DigestChanges({ digestId }: { digestId: string }) {
  const [changes, setChanges] = useState<{ before: string; now: string } | null>(null);
  useEffect(() => {
    setChanges(null);
    newsApi.digestChanges(digestId).then((r) => setChanges(r.changes)).catch(() => {});
  }, [digestId]);
  if (!changes) return null;
  return (
    <p className="text-[13px] text-muted">
      {DIGEST_NOT_COMPARED}{' '}
      <a className="text-accent underline" href={`#/changes/${changes.before}/${changes.now}`}>
        See what changed in the posts
      </a>
    </p>
  );
}
