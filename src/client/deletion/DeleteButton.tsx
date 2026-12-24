// The button that deletes a collection or a selection, and the dialog that asks first.

import React, { useEffect, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { ApiError, api } from '../api';
import { Button, Callout, Spinner } from '../ui';
import { DeletionDialogBody } from './DeletionDialogBody';
import type { DeletableKind, Deletion } from '../../shared/deletion';
import type { Id } from '../../shared/types';

interface Props {
  kind: DeletableKind;
  id: Id;
  /** Called once it is gone. */
  onDeleted: () => void;
}

export function DeleteButton(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)} icon={<Trash2 className="h-4 w-4" />}>
        Delete {props.kind}
      </Button>
      {open ? <DeleteDialog {...props} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function DeleteDialog({ kind, id, onDeleted, onClose }: Props & { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [deletion, setDeletion] = useState<Deletion | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    ref.current?.showModal();
    api
      .deletion(kind, id)
      .then(setDeletion)
      .catch((err) => setMessage((err as Error).message));
  }, [kind, id]);

  const remove = async () => {
    if (!deletion) return;
    setDeleting(true);
    setMessage(null);
    try {
      await api.deletePart(kind, id, deletion.token);
      onDeleted();
    } catch (err) {
      // A refusal carries the list as it is now.
      const now = err instanceof ApiError ? (err.body as Partial<Deletion> | undefined) : undefined;
      if (now?.list && now.token) setDeletion(now as Deletion);
      // Where a job uses it, the list is replaced by that; no second sentence is needed.
      setMessage(now?.inUse ? null : (err as Error).message);
      setDeleting(false);
    }
  };

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-label={`Delete ${kind}`}
      className="m-auto max-h-[85vh] w-[min(32rem,calc(100vw-2rem))] overflow-y-auto rounded-lg border border-rule bg-card p-0 text-ink backdrop:bg-ink/40"
    >
      <div className="space-y-4 p-5 text-[13px] leading-relaxed">
        <h2 className="text-[15px] font-semibold break-words" dir="auto">
          Delete this {kind}
          {deletion?.list.name ? `: ${deletion.list.name}` : ''}?
        </h2>
        {message ? <Callout tone="warn">{message}</Callout> : null}
        {deletion ? <DeletionDialogBody deletion={deletion} /> : message ? null : <Spinner />}
        <div className="flex flex-wrap justify-end gap-2">
          <Button onClick={() => ref.current?.close()} autoFocus>
            {deletion?.inUse ? 'Close' : 'Cancel'}
          </Button>
          {deletion && !deletion.inUse ? (
            <Button variant="danger" onClick={() => void remove()} loading={deleting} icon={<Trash2 className="h-4 w-4" />}>
              Delete
            </Button>
          ) : null}
        </div>
      </div>
    </dialog>
  );
}
