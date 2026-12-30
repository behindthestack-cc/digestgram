import { ResultCheck } from '../scopeCheck/ResultCheck';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, ExternalLink, Printer, Trash2, ArrowLeft } from 'lucide-react';
import { api, loadFailure } from '../api';
import { navigate } from '../navigation/route';
import { Button, Callout, Card, CardHeader, InlineList, SectionTitle, Spinner, formatDateTime, formatNumber } from '../ui';
import { DigestOrigins } from '../digests/DigestOrigins';
import { DigestVersion } from '../DigestVersion';
import { ExportButton } from '../export/ExportButton';
import type { Digest } from '../../shared/types';
import type { MadeFrom } from '../../shared/analyses';
import { UnreadNote } from '../runs/UnreadNote';
import { MadeFromCard } from '../digests/MadeFromCard';
import { digestDeletionWords } from '../digests/deletionWords';
import { selectionName } from '../names';
import { MadeFromItList } from '../madeFrom/MadeFromIt';
import { QuestionBox } from '../questions/QuestionBox';
import { Warnings } from '../warnings/Warnings';
import { useIncompleteInput } from '../warnings/useIncompleteInput';
import { DigestChanges } from '../findingNews/DigestChanges';
import { modelTextDirection } from '../../shared/textDirection';
import { withDirections } from '../../shared/storedDigest';
import { modelName, priceWords } from '../../shared/subscription';

export function DigestPage({ id }: { id: string }) {
  const [digest, setDigest] = useState<Digest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [frameHeight, setFrameHeight] = useState(640);

  const observer = useRef<ResizeObserver | null>(null);
  /**
   * Keep the frame as high as its document instead of scrolling inside a fixed box: a short digest
   * used to leave a large empty area under the colophon, and a quote's original opens and closes.
   * Called on load, because the frame holds another, blank document before.
   */
  const follow = useCallback(() => {
    const root = frame.current?.contentDocument?.documentElement;
    if (!root) return;
    observer.current?.disconnect();
    observer.current = new ResizeObserver(() => {
      const height = Math.ceil(root.getBoundingClientRect().height);
      if (height > 0) setFrameHeight(height);
    });
    observer.current.observe(root);
  }, []);
  useEffect(() => () => observer.current?.disconnect(), []);

  /** Undefined until it has been asked for. */
  const [madeFrom, setMadeFrom] = useState<MadeFrom | null | undefined>(undefined);
  const [madeFromError, setMadeFromError] = useState<string | null>(null);
  useEffect(() => {
    setMadeFrom(undefined);
    setMadeFromError(null);
    api
      .madeFrom(id)
      .then((r) => setMadeFrom(r.madeFrom))
      .catch((err) => setMadeFromError((err as Error).message));
  }, [id]);

  useEffect(() => {
    api
      .digest(id)
      .then((r) => setDigest(r.digest))
      .catch((err) => setError(loadFailure(err)));
  }, [id]);

  const gap = useIncompleteInput(madeFrom?.selection.id);
  const html = useMemo(() => withDirections(digest?.html ?? ''), [digest]);

  if (error) return <Callout tone="bad">{error}</Callout>;
  if (!digest) return <Spinner />;

  const download = () => {
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${digest.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60) || 'digest'}.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const remove = async () => {
    if (!window.confirm(digestDeletionWords('Delete this digest?', madeFrom?.madeFromIt))) return;
    await api.deleteDigest(digest.id);
    navigate('library');
  };

  const print = () => {
    const frame = document.getElementById('digest-frame') as HTMLIFrameElement | null;
    frame?.contentWindow?.focus();
    frame?.contentWindow?.print();
  };

  const m = digest.meta;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        {/* Under this width the buttons go below, so that the title keeps room to be read. */}
        <div className="min-w-0 basis-80 grow">
          <button
            type="button"
            onClick={() => navigate('library')}
            className="mb-1 flex cursor-pointer items-center gap-1.5 text-[12.5px] text-muted hover:text-accent"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> all digests
          </button>
          <h1 dir={modelTextDirection(digest.title)} className="font-serif text-[26px] leading-tight font-medium text-ink">
            {digest.title}
          </h1>
          <p className="mt-1 text-[13px] text-muted">
            {digest.projectName} · {formatDateTime(digest.createdAt)}
            {digest.length ? ` · ${digest.length} digest` : ''}
            {madeFrom ? (
              <>
                {' '}
                · from the selection “
                <a className="text-accent underline" href={`#/selection/${madeFrom.selection.id}`} dir="auto">
                  {selectionName(madeFrom.selection)}
                </a>
                ”
              </>
            ) : null}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={print} icon={<Printer className="h-3.5 w-3.5" />}>
            Print
          </Button>
          <Button size="sm" onClick={download} icon={<Download className="h-3.5 w-3.5" />}>
            Download HTML
          </Button>
          <a
            className="inline-flex items-center gap-2 rounded-md border border-rule bg-card px-2.5 py-1.5 text-[13px] font-medium text-ink transition-colors hover:bg-[#f3f0e9]"
            href={`/api/digests/${digest.id}/html`}
            target="_blank"
            rel="noreferrer"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Open standalone
          </a>
          <ExportButton of="digests" id={digest.id} />
          <Button size="sm" variant="ghost" onClick={remove} icon={<Trash2 className="h-3.5 w-3.5" />}>
            Delete
          </Button>
        </div>
      </header>

      {/* The key: which warnings were closed is read when it is mounted, and the selection is known only later. */}
      <Warnings key={madeFrom?.selection.id} warnings={gap ? [gap] : []} selectionId={madeFrom?.selection.id} />

      <DigestChanges digestId={digest.id} />

      <UnreadNote note={m.note} />
      <ResultCheck of="digests" id={digest.id} />

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_260px]">
        <div className="min-w-0 overflow-hidden rounded-lg border border-rule bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
          <iframe
            id="digest-frame"
            ref={frame}
            title={digest.title}
            srcDoc={html}
            onLoad={follow}
            style={{ height: frameHeight }}
            className="block w-full border-0"
          />
        </div>

        <aside className="min-w-0 space-y-4">
          {madeFromError ? <Callout tone="bad" title="Its selection could not be loaded">{madeFromError}</Callout> : null}
          {madeFrom === undefined ? null : <MadeFromCard madeFrom={madeFrom} />}
          <Card>
            <CardHeader title="How this was made" />
            <div className="space-y-4 p-5 text-[13px]">
              <div>
                <SectionTitle>Topic</SectionTitle>
                <p className="text-ink/90">{m.topicStatement || '—'}</p>
              </div>
              <div>
                <SectionTitle>Window</SectionTitle>
                <p className="text-ink/90">
                  {m.windowFrom} → {m.windowTo}
                </p>
              </div>
              <div>
                <SectionTitle>Funnel</SectionTitle>
                <dl className="space-y-1">
                  <Row k="channels read" v={formatNumber(m.channelsCount)} />
                  <Row k="posts read" v={formatNumber(m.postsConsidered)} />
                  <Row k="posts in digest" v={formatNumber(m.postsInDigest)} />
                  <Row k="depth" v={m.depth} />
                </dl>
              </div>
              <DigestOrigins origins={m.origins} />
              <div>
                <SectionTitle>Models</SectionTitle>
                <div className="space-y-1">
                  {m.models.writer ? <ModelRow label="writer" id={m.models.writer} /> : null}
                  {m.models.filter ? <ModelRow label="filter" id={m.models.filter} /> : null}
                  {m.models.reader ? <ModelRow label="reader" id={m.models.reader} /> : null}
                  {m.models.jev ? <ModelRow label="jev" id={m.models.jev} /> : null}
                </div>
              </div>
              <div>
                <SectionTitle>Cost</SectionTitle>
                <p className="font-medium text-ink tabular-nums">{priceWords(m.costUsd, m.subscriptionTokens)}</p>
              </div>
              <DigestVersion version={m.appVersion} />
              {digest.doc.themes.length > 0 ? (
                <div>
                  <SectionTitle>Themes</SectionTitle>
                  <InlineList items={digest.doc.themes} dirOf={modelTextDirection} />
                </div>
              ) : null}
              <a className="block text-accent underline" href={`#/run/${digest.runId}`}>
                Inspect the run →
              </a>
            </div>
          </Card>
        </aside>
      </div>

      {madeFrom ? (
        <>
          <MadeFromItList items={madeFrom.madeFromIt} />
          <QuestionBox selectionId={madeFrom.selection.id} after={{ kind: 'digest', id: digest.id }} />
        </>
      ) : null}
    </div>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-muted">{k}</dt>
      <dd className="font-medium text-ink tabular-nums">{v}</dd>
    </div>
  );
}

function ModelRow({ label, id }: { label: string; id: string }) {
  const name = modelName(id);
  return (
    <div className="flex items-baseline justify-between gap-2">
      <span className="shrink-0 text-muted">{label}</span>
      {/* A name with its source is long and breaks; an id of OpenRouter is cut off. */}
      <span className={`min-w-0 font-mono text-[11.5px] text-ink ${name === id ? 'truncate' : 'text-right'}`} title={name}>
        {name}
      </span>
    </div>
  );
}
