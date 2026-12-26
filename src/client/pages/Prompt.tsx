// One prompt, at #/prompts/<id>.

import React, { useCallback, useEffect, useState } from 'react';
import { api, loadFailure } from '../api';
import { Callout, Spinner } from '../ui';
import { navigate } from '../navigation/route';
import { PromptDetail } from '../prompts/PromptDetail';
import type { PromptPage } from '../../shared/prompts';

export function PromptPageView({ id }: { id: string }) {
  const [page, setPage] = useState<PromptPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => api.prompt(id).then(setPage, (err) => setError(loadFailure(err))), [id]);
  useEffect(() => {
    void load();
  }, [load]);
  if (error) return <Callout tone="bad">{error}</Callout>;
  if (!page) return <Spinner />;
  return (
    <PromptDetail
      page={page}
      onChanged={load}
      onDeleted={() => navigate('prompts')}
    />
  );
}
