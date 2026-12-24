// The prompts, at #/prompts: the ones the app brings along and the saved ones.

import React, { useEffect, useState } from 'react';
import { api, loadFailure } from '../api';
import { Callout, Spinner } from '../ui';
import { PromptList } from '../prompts/PromptList';
import type { ListedPrompt } from '../../shared/prompts';

export function PromptsPage() {
  const [prompts, setPrompts] = useState<ListedPrompt[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.prompts().then((r) => setPrompts(r.prompts), (err) => setError(loadFailure(err)));
  }, []);
  if (error) return <Callout tone="bad">{error}</Callout>;
  if (!prompts) return <Spinner />;
  return <PromptList prompts={prompts} />;
}
