// The posts of one group of a comparison, and the button that makes a selection of them (#163).

import React, { useRef, useState } from 'react';
import { Button, Callout } from '../ui';
import { navigate } from '../navigation/route';
import { PostList } from '../posts/PostList';
import { changesApi, type GroupPage } from './api';
import { EditedPost } from './EditedPost';
import { GONE_WORDS, groupTitle, splitGroup, sideOfGroup, REASON_WORDS } from '../../shared/changes';
import { countWords } from '../../shared/words';

export function GroupList({ earlier, later, group, pair, count }: { earlier: string; later: string; group: string; pair: [string, string] | null; count: number }) {
  const before = useRef<GroupPage['before']>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { reason } = splitGroup(group);
  const collectionId = sideOfGroup(group) === 'earlier' ? earlier : later;

  const make = async () => {
    setBusy(true);
    setError(null);
    try {
      const made = await changesApi.choose(earlier, later, group, pair);
      navigate(`selection/${made.selectionId}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3 px-1">
        <Button onClick={() => void make()} loading={busy}>
          Make a selection of {countWords(count, 'post')}
        </Button>
        <span className="text-[12.5px] text-muted">
          To read them, ask questions or write a digest. Costs nothing. It lives in the {sideOfGroup(group)} collection, which holds these posts.
        </span>
      </div>
      {error ? <Callout tone="bad">{error}</Callout> : null}
      <PostList
        key={group + (pair?.join() ?? '')}
        scope={{ collectionId }}
        title={groupTitle(group)}
        subtitle={group === 'gone' ? GONE_WORDS : reason ? REASON_WORDS[reason] : group === 'edited' ? 'Both texts, with the words that differ marked.' : 'Newest first.'}
        load={{
          key: `${earlier} ${later} ${group} ${pair?.join() ?? ''}`,
          page: (filter, after) =>
            changesApi.posts(earlier, later, group, pair, filter, after).then((r) => {
              before.current = r.before;
              return r.page;
            }),
        }}
        body={
          group === 'edited'
            ? (post) => <EditedPost before={before.current?.[`${post.channelTgId}:${post.msgId}`] ?? ''} after={post.text} />
            : undefined
        }
      />
    </div>
  );
}
