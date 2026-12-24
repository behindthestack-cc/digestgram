// The posts of a selection as a digest names them: its page's links and those of its export.

import * as db from '../db.js';
import type { Id } from '../../shared/types.js';
import { postKey } from './digestCorpus.js';
import type { SourceInfo } from './renderer.js';

export const sourcesOf = (selectionId: Id): Map<string, SourceInfo> =>
  new Map(
    db.listPosts(selectionId).map((post) => [
      postKey(post),
      {
        url: post.url,
        channel: post.channelTitle ?? post.channelTgId,
        username: post.channelUsername ?? null,
        date: post.date,
        views: post.views,
        text: post.text,
      },
    ]),
  );
