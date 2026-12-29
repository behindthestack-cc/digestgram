import React, { useEffect, useState } from 'react';
import { BookOpen, Trash2, ArrowRight } from 'lucide-react';
import { api } from '../api';
import { navigate } from '../navigation/route';
import { Button, Card, EmptyState, Pill, Spinner, formatDateTime } from '../ui';
import type { DigestSummary } from '../../shared/types';
import { countWords } from '../../shared/words';
import { digestDeletionWords } from '../digests/deletionWords';
import { lengthLabel } from '../../shared/digestLength';
import { modelTextDirection } from '../../shared/textDirection';
import { priceWords } from '../../shared/subscription';

export function LibraryPage() {
  const [digests, setDigests] = useState<DigestSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .digests()
      .then((r) => setDigests(r.digests))
      .catch((err) => setError((err as Error).message));
  }, []);

  const remove = async (d: DigestSummary) => {
    // Without the list it can still be deleted.
    const made = await api.madeFrom(d.id).catch(() => null);
    if (!window.confirm(digestDeletionWords(`Delete the digest “${d.title}”?`, made?.madeFrom?.madeFromIt))) return;
    await api.deleteDigest(d.id);
    setDigests((prev) => (prev ?? []).filter((x) => x.id !== d.id));
  };

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-[22px] font-semibold tracking-tight text-ink">Digests</h1>
        <p className="mt-1 text-[13.5px] text-muted">Every digest is stored with its sources, funnel and cost.</p>
      </header>

      {error ? <p className="text-[13px] text-bad">{error}</p> : null}

      {digests === null ? (
        <Spinner />
      ) : digests.length === 0 ? (
        <EmptyState
          icon={<BookOpen className="h-8 w-8" />}
          title="No digests yet"
          description="Start a run from a project and the finished document will appear here."
        />
      ) : (
        <div className="grid gap-3">
          {digests.map((d) => (
            <Card key={d.id} className="transition-colors hover:border-[#cfcabd]">
              <div className="flex items-start justify-between gap-4 p-5">
                <div className="min-w-0">
                  <p className="text-[11.5px] font-semibold tracking-wider text-accent uppercase">{d.projectName}</p>
                  <a
                    href={`#/digest/${d.id}`}
                    dir={modelTextDirection(d.title)}
                    className="mt-0.5 block font-serif text-[19px] leading-snug font-medium text-ink hover:text-accent"
                  >
                    {d.title}
                  </a>
                  <p dir={modelTextDirection(d.summary)} className="mt-1.5 line-clamp-2 text-[13.5px] text-muted">{d.summary}</p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <Pill>{formatDateTime(d.createdAt)}</Pill>
                    {d.length ? <Pill>{lengthLabel(d.length)}</Pill> : null}
                    <Pill>{countWords(d.meta.channelsCount, 'channel')}</Pill>
                    <Pill>{countWords(d.meta.postsInDigest, 'post')}</Pill>
                    <Pill>depth {d.meta.depth}</Pill>
                    <Pill wrap={Boolean(d.meta.subscriptionTokens)}>{priceWords(d.meta.costUsd, d.meta.subscriptionTokens)}</Pill>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button size="sm" variant="ghost" onClick={() => remove(d)} icon={<Trash2 className="h-3.5 w-3.5" />}>
                    Delete
                  </Button>
                  <Button size="sm" onClick={() => navigate(`digest/${d.id}`)} icon={<ArrowRight className="h-3.5 w-3.5" />}>
                    Read
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
