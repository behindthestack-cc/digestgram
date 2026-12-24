# Reading the comments of public channels

Research for step 5 of the roadmap (#69): can Digestgram read comments without joining, and how should it fetch them.

**In short:** the comments of the one channel that had any could be read without being a member of its discussion group. The
number of comments on the post was right, and any block of a thread could be reached by its rank. **But the account was
subscribed to that channel, and its longest thread had only about 60 comments.** So three things that step 5 depends on are
still open: a channel the account isn't subscribed to, a thread of more than 100 comments, and the largest page.

## What this rests on

One read-only test with a real account on 2026-12-24: 28 requests, six public channels in two languages, the newest 100 posts
of each. The channels were picked without knowing whether they have comments, and five of the six had none.

| Label | Language | Subscribed | Has a discussion group | Posts with comments open |
|---|---|---|---|---|
| A, B | ru, en | no | no | 0 of 200 |
| C | en | yes | no | 0 of 100 |
| D | ru | **yes** | yes, the account isn't a member | 95 of 100 |
| E, F | en | no | no | 0 of 200 |

Everything measured about comments comes from **one** group and three of its threads: about 60 comments, about 15, and none.
The group has no public name.

How sure a statement is:

- **Measured**: seen in this test. Holds for that one group.
- **Documented**: core.telegram.org says so, read on 2026-12-24.
- **Package**: read in the source of the `telegram` package 2.26.22 (schema layer 198).
- **Concluded**: follows from the others, but was neither seen nor written anywhere.
- **OPEN**: not answered.

## The six questions

### 1. Without joining?

- **Measured:** `messages.getReplies` with the *channel* and the *post id* answers for an account that isn't a member of the group.
- **Measured:** `messages.getDiscussionMessage` isn't needed first. It gives one message, the group's copy of the post. Asking with the group and the id of that copy gave the same comments.
- **Measured:** a group without a public name can be read this way.
- **OPEN:** the same for an account that isn't subscribed to the *channel*. The documentation says that comments can be shown "without actually joining the group", and names no condition about the channel. Posts of channels without a subscription could be read (four of four).

### 2. A block from the middle?

- **Measured:** yes. An answer holds the comments from rank `start` to `start + limit`, newest first, where `start` = rank of the offset + `add_offset`. This predicts the size of all 11 answers for the longest thread. Five blocks at even distances covered exactly the comments they should, and the last block was the same 20 as the oldest 20 read from the other end.
- **Measured:** the rank of the offset is the number of comments with an id equal to or above `offset_id`. Without an offset it is 0.
- **Measured:** a window that begins before the newest comment is cut off, not moved: 17 comments came instead of 20.
- **Measured, and different from the documentation:** `offset_id_offset` in the answer is the rank of the *offset*, without `add_offset`. The documentation calls it the position of the first message in the answer. When the rank is 0, the field is missing.
- **Measured:** aiming by id or by date doesn't work. The id halfway between the oldest and the newest comment was at about a tenth of the ranks. Only the newest comment was younger than the date halfway. Most comments come in the first hours, and a few come much later.
- **OPEN:** whether there is a largest `add_offset`. The largest one that met comments was about 40.

### 3. How many, in which order?

- **Measured:** newest first, by id and by date.
- **Measured:** asking for 200 isn't refused. The answer held the whole thread of about 60. This says nothing about the largest page.
- **Documented:** `limit` is "typically between 1 and 100". `getHistory` did return 100.
- **OPEN:** the largest page of `getReplies`.
- **OPEN:** reading on from a full page. Only the end was seen: after the oldest comment comes an empty answer that still holds `count`.

### 4. What a comment looks like

Measured in the 76 comments of two threads:

| What | Seen |
|---|---|
| `replies` | on none. Telegram reports no number of replies for a comment |
| `views` | on none |
| `reply_to` | on all. An answer to the post has only `reply_to_msg_id`, the id of the group's copy of the post. An answer to a comment has that comment's id there, and the copy's id in `reply_to_top_id` |
| answers to another comment | 48 of 76, so more than answers to the post. For 47 of the 48, the comment they answer was in the thread |
| `reply_to.quote_text` | on 7: words of the comment it answers, repeated in this one |
| `reactions.results` | on 39: a reaction and its count |
| `reactions.recent_reactions` | on the same 39: names people who reacted |
| `reactions` without any result | on 1 |
| `edit_date` | on 43. In most cases `edit_hide` is set too, so it doesn't mean that the text was changed |
| media without text | 2, both photos |
| sender | a user on all 76. Every sender was in `users` of the answer |

- **Measured:** `users` also holds people who wrote nothing: 58 people for 33 senders in the longest thread. **Concluded:** they are mostly the ones who reacted.
- **Measured:** the copy of the post is neither in the answer of `getReplies` nor in `count`.
- **Documented, not met:** `from_id` is the group's id for an anonymous admin, the channel's id for the channel itself, and the id of another channel when someone writes in its name. A deleted account is a user with `deleted` set.
- **Documented, not met:** `reply_to.reply_to_peer_id` for accounts that aren't members. It was on none of the comments.

### 5. No comments, closed comments, private group

| Case | Answer | |
|---|---|---|
| comments open, none written | no error, no messages, `count` 0 | **Measured**, one post |
| channel without a discussion group | `MSG_ID_INVALID`, also from `getDiscussionMessage` | **Measured**, one post |
| past the end of a thread | no error, no messages, the real `count` | **Measured** |
| comments of this post closed, or the post deleted | probably also `MSG_ID_INVALID` | **OPEN** |
| group that can't be read without joining | `CHANNEL_PRIVATE` | **Documented**, not met |

- **Concluded:** the error alone doesn't give the reason. What the post carried when it was read has to be added.
- In channel D, 5 of 100 posts have no comments field. **Concluded:** they fit the parts of two albums, where only one message carries the field. This wasn't checked.

### 6. What the post already carries

- **Measured:** `getHistory` gives the number of comments with the post, in `replies.replies` with `comments` set. It was equal to `count` of `getReplies` in three of three threads.
- **Measured:** `replies.max_id` is there exactly when there are comments (82 of 95 posts). `recent_repliers` too, and it names people.
- **Measured:** reactions come with the posts of channels with and without a subscription. `top_reactors` is on some posts and names people.
- **Measured:** `has_link` on the channel matched in six of six channels: without it, none of 500 posts had the comments field. With it, 95 of 100 had.
- **OPEN:** `has_link` and the comments field for a channel *with* a discussion group that the account isn't subscribed to. All four channels without a subscription lacked both. They probably have no group, but the test can't tell this from Telegram hiding it.

## How sure

| Answer | How sure | Why |
|---|---|---|
| Not being a member of the group is fine | good | one group, 13 answers, and the documentation says the same |
| Not being subscribed to the channel is fine | **weak** | not seen, only documented |
| Blocks by rank in a short thread | good | 11 of 11 answers fit one rule |
| Blocks by rank at a depth of hundreds or thousands | **weak** | not seen |
| 100 comments in one request | medium | documented as typical, not seen |
| The post's number equals `count` | medium | three threads of one group |
| Comments carry no number of replies | good | 76 of 76, and the documentation says the same |
| Most comments answer other comments | medium | one group. The share will differ elsewhere |
| No `has_link` means no comments | medium | five of five channels, but only one of them with a subscription |
| Closed comments, deleted posts, private groups, senders that aren't users | none | not met |

## How to fetch

N is the number of comments of the post. Pages of 100 and depths beyond a short thread are not measured.

| Way | Request | Requests for 100 |
|---|---|---|
| Newest | `getReplies`, `limit` 100 | 1 |
| Spread, N up to 100 | the same: it returns the whole thread | 1 |
| Spread, N over 100 | five times `limit` 20, block k = 0..4 at rank `round(k * (N - 20) / 4)` | 5 |
| Most reactions or replies | pages of 100, each from the last id of the page before, up to 1,000. Then rank | `ceil(min(N, 1000) / 100)`, at most 10 |

- **The blocks as a chain.** Each block starts from the last id of the block before: `offset_id` = that id, `add_offset` = the comments to skip. New comments then don't move the blocks. `offset_id_offset` in the answer gives the rank of that id, and so says where the block *before* really was, without a further request. **Concluded** from the measured rule.
- The last block needs no check by rank: it has to hold the oldest comment. The oldest 20 can also be read with `offset_id` 1 and `add_offset` -20 (**measured**).
- **If a block lands wrong,** a date is no way out, see question 2. The way out is reading pages of 100 from the last good id.
- **A page can be shorter than asked.** The end is an empty answer or `count` reached, not a short page.

## Errors

| Error | Meaning | What the fetch does |
|---|---|---|
| `MSG_ID_INVALID` | no comment section under this id (**measured**). Probably also a post deleted or closed since the walk | list the post. If it had a number of comments when it was read, "deleted or closed since", otherwise "no comments" |
| `CHANNEL_PRIVATE` | the group can't be read without joining (**documented**) | list the post with the reason |
| `CHANNEL_INVALID`, `PEER_ID_INVALID`, `TOPIC_ID_INVALID` | wrong or outdated channel or thread (**documented**) | list the post with the reason |
| `FLOOD_WAIT_x` | wait x seconds. None came in 28 requests at one per 1.1 seconds | the same handling as the walk |
| `AUTH_KEY_DUPLICATED` | one session sent requests over two connections at once. Telegram has already ended the login (**documented**) | stop. The user has to log in again |
| `AUTH_KEY_UNREGISTERED`, `SESSION_REVOKED`, `SESSION_EXPIRED` | the login has ended (**documented**) | stop |

Two things about the package matter here (**Package**):

- By default it sleeps through waiting times of up to 60 seconds and repeats the request itself. A counter of requests around the package doesn't see this.
- It stores the option `autoReconnect: false` and never reads it. After a lost connection it reconnects and calls `getMe` by itself.

## What the fake Telegram must imitate

As measured:

- The window rule of question 2, with the window cut off at both ends, `count` in every answer, and `offset_id_offset` as the rank of the offset, missing when that is 0.
- Ids with gaps of very different sizes, and most comments in the first hours with a few much later.
- No copy of the post in the answer or in `count`.
- `reply_to` with and without `reply_to_top_id`, an answer to a comment that is gone, a `quote_text`.
- No `replies` and no `views` on a comment, `reactions` without results, an `edit_date` without a changed text.
- `users` with people who only reacted, and `recent_reactions`, `recent_repliers` and `top_reactors` that name people, for the privacy oracle.
- An empty thread with `count` 0, `MSG_ID_INVALID` for a post without a comment section, an album whose field is on one part only.

As documented or cautious, not measured:

- At most 100 comments in one answer, and a server that returns fewer than asked.
- `CHANNEL_PRIVATE` for a group, `MSG_ID_INVALID` for a deleted post.
- The channel itself, an anonymous admin, another channel, a bot and a deleted account as senders.
- Comments that arrive or disappear between two requests.

## What this changes in spec #69

1. **Number of replies:** Telegram gives none. It becomes "answers among the comments read". Complete only when the whole thread was read.
2. **Most reactions or replies:** "the first 1,000 read" are the newest 1,000.
3. **Spread up to 100 comments** costs one request and not five.
4. **Most comments answer another comment.** Judged against the post alone, "exactly right" gets the wrong meaning. The judgement needs the comment it answers.
5. **The message id of a comment** has to be stored for the link: `t.me/<channel>/<post>?comment=<id>`.
6. **People who reacted** come with the answers. Only the counts are kept.
7. **Small threads are normal.** In channel D, half of the posts with comments open had five or fewer. Shares and warnings need a smallest number of comments.

## Before step 5 relies on it

One more short test closes the most important gaps: one public channel that is known to have comments, that the account isn't
subscribed to, and that has a thread of more than 1,000. Six requests are enough: the channel, its posts, the newest with `limit` 200, the next
page, a block in the middle and the oldest block. It needs the account owner's approval again.
