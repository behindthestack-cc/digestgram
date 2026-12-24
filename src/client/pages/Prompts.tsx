// The prompts, at #/prompts: the ones the app brings along and the saved ones.

import React, { useEffect, useState } from 'react';
import { api, loadFailure } from '../api';
import { Callout, Spinner } from '../ui';
import { PromptList } from '../prompts/PromptList';
import type { ListedPrompt } from '../../shared/prompts';
import type { SuppliedDigest } from '../../shared/digestLength';

export function PromptsPage() {
  const [page, setPage] = useState<{ prompts: ListedPrompt[]; digest: SuppliedDigest } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.prompts().then(setPage, (err) => setError(loadFailure(err)));
  }, []);
  if (error) return <Callout tone="bad">{error}</Callout>;
  if (!page) return <Spinner />;
  return <PromptList prompts={page.prompts} digest={page.digest} />;
}
