# Reading the comments of public channels

Research for step 5 of the roadmap (#69): can Digestgram read comments without joining, and how should it fetch them.

> **Draft. The test with a real account has not run yet.** So far, everything here comes from Telegram's documentation
> and from reading the `telegram` package 2.26.22 (schema layer 198). Nothing was seen in a real answer.

How sure a statement is:

- **Documented**: core.telegram.org says so, read on 2026-12-24. Real answers can differ.
- **Package**: read in the source of the `telegram` package.
- **Concluded**: follows from the documentation, but nobody says it.
- **OPEN**: only the test can answer it. These are the gaps to fill.

## The six questions

### 1. Without joining?

- **Documented:** `messages.getDiscussionMessage` exists to show the comment section "without actually joining the group". A user can also comment on a post without joining the group.
- **Documented:** the comments are the thread under a copy of the post in the discussion group. `messages.getReplies` takes a peer and a message id.
- **Documented:** both methods list the error `CHANNEL_PRIVATE`, "You haven't joined this channel/supergroup". When it comes isn't said.
- **OPEN:** does `getReplies` answer for the *channel* and the *post id* when the account isn't a member of the group?
- **OPEN:** is `getDiscussionMessage` needed first? This decides whether every post costs one request more.

### 2. A block from the middle?

- **Documented:** a page starts at the rank of `offset_id` in the list plus `add_offset`, and has `limit` entries. `add_offset` counts list entries, not message ids, and may be negative. The list is the thread, newest first.
- **Concluded:** a block is reached by its rank: `add_offset = rank`. The ids don't have to be evenly spread, and nothing has to be guessed. Five blocks need five requests if the number of comments is known.
- **Concluded:** comments that arrive during the fetch move all ranks. Counting from a fixed id (`offset_id` = newest id + 1) keeps them in place.
- **Documented:** `offset_id_offset` in the answer is the position of its first message in the whole list, so the app can check where a block really was.
- **OPEN:** does this hold for `getReplies` deep in a thread of thousands, or is there a largest `add_offset`?
- **OPEN:** how far does a guess by id or by `offset_date` miss the rank? This matters only if ranks don't work.

### 3. How many, in which order?

- **Documented:** `limit` is "typically between 1 and 100". 0 gives about 20. Results come newest first.
- **OPEN:** what does `getReplies` return when asked for 200?

### 4. What a comment looks like

- **Documented:**

| Field | Meaning |
|---|---|
| `reactions` | `results` is a list of a reaction and its count. `recent_reactions` can name the people who reacted |
| `replies` | "message replies (for groups)", set on a message that starts a thread. An answer inside a thread starts no thread of its own |
| `reply_to.reply_to_msg_id` | the message it answers: the copy of the post or another comment |
| `reply_to.reply_to_top_id` | the message that started the thread |
| `reply_to.reply_to_peer_id` | the group's id, for accounts that aren't members |
| `from_id` | the sender: a user, or a channel or the group itself when someone writes in its name |
| `views` | "view count for channel posts" |

- **Concluded:** a comment probably has no number of replies of its own. The app would have to count the answers among the comments it read.
- **Concluded:** `from_id` = the group's id means an anonymous admin, and `from_id` = the channel's id means the channel itself. A deleted account is a user with `deleted` set.
- **OPEN:** which of these fields real comments have, and how often. How an answer to the post differs from an answer to a comment. Whether `users` in the answer holds every sender.
- **OPEN:** is the copied post part of the answer of `getReplies`, and is it in `count`?

### 5. No comments, closed comments, private group

- **Documented:** comments of one post can be closed by deleting its copy in the group. Errors that both methods list: `CHANNEL_INVALID`, `CHANNEL_PRIVATE`, `MSG_ID_INVALID`, `PEER_ID_INVALID`, `TOPIC_ID_INVALID`.
- **OPEN:** which of them comes for a post that never had comments. What an open but empty thread returns. Whether a group without a public name can be read.

### 6. What the post already carries

- **Documented:** a channel post has `replies` with `comments` set, the number of comments in `replies.replies`, and the group's id in `channel_id`. It has `reactions` like a comment.
- **Package:** `fetchPosts` uses `messages.getHistory`, which returns these messages whole. The app drops both fields today.
- **OPEN:** are they there for an account that isn't a member, and does the number equal `count` in the answer of `getReplies`?

## How to fetch

Holds if ranks work as documented and `getDiscussionMessage` isn't needed. N is the number of comments of the post.

| Way | Request | Requests for 100 |
|---|---|---|
| Newest | `getReplies`, `limit` 100 | 1 |
| Spread, N up to 100 | the same: it returns the whole thread | 1 |
| Spread, N over 100 | five times `limit` 20, block k = 0..4 at rank `round(k * (N - 20) / 4)` counted from a fixed id | 5 |
| Most reactions or replies | pages of 100, each from the last id of the page before, up to 1,000. Then rank | `ceil(min(N, 1000) / 100)`, at most 10 |

- One request more per post if its number of comments is unknown.
- For the fixed id, `replies.max_id` of the post should do. The documentation says it "may" be there. Without it, the first block is read first and gives the id.
- If ranks don't work deep in a thread, the way out is to aim by id or date and check with `offset_id_offset`. That needs more requests than five, and how many is **OPEN**.

## Errors

| Error | Meaning | What the fetch does |
|---|---|---|
| `CHANNEL_PRIVATE` | the group can't be read without joining | list the post with the reason |
| `MSG_ID_INVALID`, `TOPIC_ID_INVALID` | no such post or thread. Probably closed comments or a deleted post: **OPEN** | list the post with the reason |
| `CHANNEL_INVALID`, `PEER_ID_INVALID` | wrong or outdated channel | list the post with the reason |
| `FLOOD_WAIT_x` | wait x seconds | the same handling as the walk |
| `AUTH_KEY_DUPLICATED` | one session sent requests over two connections at once. Telegram has already ended the login | stop. The user has to log in again |
| `AUTH_KEY_UNREGISTERED`, `SESSION_REVOKED`, `SESSION_EXPIRED` | the login has ended | stop |

Two things about the package matter here (**Package**):

- By default it sleeps through waiting times of up to 60 seconds and repeats the request itself. A counter of requests around the package doesn't see this.
- It stores the option `autoReconnect: false` and never reads it. After a lost connection it reconnects and calls `getMe` by itself.

## What the fake Telegram must imitate

Documented, to be confirmed by the test:

- `getReplies` with `offset_id`, `offset_date`, `add_offset`, `limit` capped at 100, newest first, and `count` and `offset_id_offset` in the answer.
- Ids in a thread with gaps of different sizes, because the group holds other messages too.
- Senders: users, a deleted account, a bot, another channel, the channel itself, the group itself.
- Comments with and without reactions, media without text, answers to the post and to other comments.
- `users` and `chats` next to the messages with unique names, usernames and numbers, and `recent_reactions` with people, for the privacy oracle.
- A comment that arrives and one that is deleted between two requests.

**OPEN:** the answer for a post without comments, for closed comments and for a private group, and whether the copied post is in the list.

## What this may change in spec #69

Proposals. The test decides about the ones that depend on it.

1. **Number of replies.** The spec stores a "number of replies" per comment and ranks by it. If comments carry none, it becomes "answers among the comments read", and the page has to say so.
2. **"The first 1,000 read".** Telegram returns the newest first, so for a longer thread these are the newest 1,000. The page should say "the newest 1,000", or the spec should ask for another order.
3. **Spread up to 100 comments** costs one request and not five. The estimate has to know this, or "requests equal to the estimate" fails for small threads.
4. **The message id of a comment** isn't in the list of stored fields. The link to the original needs it: `t.me/<channel>/<post>?comment=<id>`.
5. **People who reacted** can be named in `recent_reactions`. The spec should say that only the counts are kept.
