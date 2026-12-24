# Reading the comments of public channels

Research for step 5 of the roadmap (#69): can Digestgram read comments without joining, and how should it fetch them.

**In short:** yes. The comments of public channels can be read without subscribing to the channel and without joining its
discussion group. One request returns up to 100 comments. Any block of a thread can be reached by its rank, and the answers say
where it really was. The number of comments on the post was right every time. Not covered: threads of many thousands, closed
comments, and groups that can't be read.

## What this rests on

Two read-only tests with a real account on 2026-12-24, 40 requests in all.

| Label | Test | Language | Subscribed | Has a discussion group | Posts with comments open |
|---|---|---|---|---|---|
| A, B, E, F | 1 | ru, en | no | no | 0 of 400 |
| C | 1 | en | yes | no | 0 of 100 |
| D | 1 | ru | yes | yes, without a public name | 95 of 100 |
| R1 | 2 | ru | **no** | yes, with a public name | 99 of 100 |
| P1 | 2 | fa | **no** | yes, with a public name | 93 of 100 |

The account isn't a member of any of the groups whose comments were read. Comments were read under six posts of three channels:
threads of about 1,100 and 750 (P1), 400 (R1), 60, 15 and none (D). That makes 676 different comments.

How sure a statement is:

- **Measured**: seen in these tests.
- **Documented**: core.telegram.org says so, read on 2026-12-24.
- **Package**: read in the source of the `telegram` package 2.26.22 (schema layer 198).
- **Concluded**: follows from the others, but was neither seen nor written anywhere.
- **OPEN**: not answered.

## The six questions

### 1. Without joining?

- **Measured:** `messages.getReplies` with the *channel* and the *post id* answers for an account that isn't subscribed to the channel and isn't a member of the group. In three of three groups the account wasn't a member of, two of them behind channels without a subscription.
- **Measured:** `messages.getDiscussionMessage` isn't needed first. It gives one message, the group's copy of the post. Asking with the group and the id of that copy gave the same comments.
- **Measured:** a group without a public name could be read too. There the account was subscribed to the channel.
- **OPEN:** a group that can't be read. None turned up.

### 2. A block from the middle?

- **Measured:** yes. An answer holds the comments from rank `start` to `start + limit`, newest first, where `start` = rank of the offset + `add_offset`. Every answer of both tests fits this rule.
- **Measured:** it holds past rank 1,000. In the longest thread the newest 100, a block in the middle and the oldest 100 were exactly where they were asked for, without a comment in two blocks.
- **Measured:** one jump from the top (`add_offset` above 1,000) gave the same 100 comments as the way over the middle block.
- **Measured:** the rank of the offset is the number of comments with an id equal to or above `offset_id`. Without an offset it is 0.
- **Measured, and different from the documentation:** `offset_id_offset` in the answer is the rank of the *offset*, without `add_offset`. The documentation calls it the position of the first message in the answer. When the rank is 0, the field is missing.
- **Measured:** a window that begins before the newest comment is cut off, not moved: 17 comments came instead of 20.
- **Measured:** aiming by id or by date doesn't work. In a thread of about 60, the id halfway between the oldest and the newest was at a tenth of the ranks, and only the newest comment was younger than the date halfway. In the longest thread, about half of the comments came within the first hour and the rest over half a day.
- **OPEN:** jumps far beyond 1,000. There was no wall at 1,000. That doesn't show that 10,000 works.

### 3. How many, in which order?

- **Measured:** 100 at most. Asking for 200 isn't refused and returns 100. All seven requests for 100 or more in threads of that size returned exactly 100.
- **Measured:** newest first, by id and by date.
- **Measured:** the next page, asked for with the last id of the page before, follows on without a gap in rank and without a double.
- **Measured:** after the oldest comment comes an empty answer that still holds `count`.

### 4. What a comment looks like

Measured in the 676 comments:

| What | Seen |
|---|---|
| `replies` | on none. Telegram reports no number of replies for a comment |
| `views` | on none |
| `reply_to` | on all. An answer to the post has only `reply_to_msg_id`, the id of the group's copy of the post. An answer to a comment has that comment's id there, and the copy's id in `reply_to_top_id` |
| answers to another comment | 545, or four of five. In a page of 100, five of six of the answered comments were in the same page |
| `reactions.results` | on 121: a reaction and its count |
| `reactions` without any result | on 8 |
| `reactions.recent_reactions` | wherever there are results. Names people who reacted |
| `reply_to.quote_text` | on 8: words of the comment it answers, repeated in this one |
| `edit_date` | on 164. Often `edit_hide` is set too, so it doesn't mean that the text was changed |
| media without text | 17: photos, and documents such as stickers or videos |

Who wrote the 676:

| Sender | How it shows | Seen |
|---|---|---|
| a person | `from_id` is a user | 558 |
| a deleted account | a user with `deleted` set. It keeps its own id, so it can still be told from others | 87, all in R1, almost half of the comments read there |
| another channel | `from_id` is a channel, neither the group nor the channel of the post | 23, all in P1 |
| a bot | a user with `bot` set | 5 |
| nobody | **no `from_id` at all**, and a `post_author` with a text | 3 |

- **Concluded:** the ones without `from_id` are anonymous admins of the group. The documentation says something else: that `from_id` is then the group's id. Neither that form nor a comment by the channel itself was met. An app has to take both.
- **Measured:** `post_author` is a text that can name a person.
- **Measured:** `users` in the answer also holds people who wrote nothing: 76 people for 46 senders in one page, and 58 for 33 in another. **Concluded:** they are mostly the ones who reacted. `chats` holds the channels that wrote.
- **Measured:** a text can mention someone by name without an @. The account number is then in `entities`.
- **Measured:** the copy of the post is neither in the answer of `getReplies` nor in `count`.
- **Measured:** reactions gather at the beginning of a thread. In the longest one, the most on a comment was 118 among the oldest 20. In the newest 100 and in the middle block it was 1 and 2.
- **Measured:** a few accounts write a lot. In five of six pages of 100, the three most active wrote more than a third.
- **Documented, not met:** `reply_to.reply_to_peer_id` for accounts that aren't members. It was on none.

### 5. No comments, closed comments, private group

| Case | Answer | |
|---|---|---|
| comments open, none written | no error, no messages, `count` 0 | **Measured**, one post |
| channel without a discussion group | `MSG_ID_INVALID`, also from `getDiscussionMessage` | **Measured**, one post |
| past the end of a thread | no error, no messages, the real `count` | **Measured** |
| comments of this post closed, or the post deleted | probably also `MSG_ID_INVALID` | **OPEN** |
| group that can't be read without joining | `CHANNEL_PRIVATE` | **Documented**, not met |

- **Concluded:** the error alone doesn't give the reason. What the post carried when it was read has to be added.
- A few posts of D, R1 and P1 have no comments field: 5, 1 and 7 of 100. **Concluded:** they are parts of albums, where only one message carries the field. In all three channels the numbers fit this exactly. No such part was asked for its comments.

### 6. What the post already carries

- **Measured:** `getHistory` gives the number of comments with the post, in `replies.replies` with `comments` set, also without a subscription. It was equal to `count` of `getReplies` in six of six threads.
- **Measured:** `replies.max_id` and `recent_repliers` are there exactly when there are comments. `recent_repliers` names people, and so does `top_reactors` on some posts.
- **Measured:** `has_link` on the channel says whether there is a discussion group, also without a subscription. It matched in eight of eight channels: without it, none of 500 posts had the comments field.
- **Measured:** the posts of one channel can belong to **two** discussion groups. Among 100 neighbouring posts this was so in R1 and in P1. **Concluded:** the channel changed its group, or shows posts of another channel. The id of a comment is only unique within its group, not within the channel.

## How sure

| Answer | How sure | Why |
|---|---|---|
| Neither a subscription nor a membership is needed | good | three groups of three, two without a subscription, and the documentation agrees |
| Blocks by rank, to a depth of about 1,100 | good | every answer fits one rule, and the places were confirmed |
| Blocks by rank at many thousands | weak | not seen |
| 100 comments in one request | good | asked for 200, got 100. Full pages in two channels |
| The post's number equals `count` | good | six threads of three channels |
| Comments carry no number of replies | good | 676 of 676, and the documentation agrees |
| `has_link` tells whether there are comments at all | good | eight channels, six of them without a subscription |
| Most comments answer other comments | medium | all three channels, but the share will differ |
| Reactions gather among the oldest comments | medium | one long thread |
| No `from_id` means an anonymous admin | medium | three comments, and nothing says so |
| Closed comments, deleted posts, groups that can't be read | none | not met |

## How to fetch

N is the number of comments of the post.

| Way | Request | Requests for 100 |
|---|---|---|
| Newest | `getReplies`, `limit` 100 | 1 |
| Spread, N up to 100 | the same: it returns the whole thread | 1 |
| Spread, N over 100 | five times `limit` 20, block k = 0..4 at rank `round(k * (N - 20) / 4)` | 5 |
| Most reactions or replies | pages of 100, each from the last id of the page before, up to 1,000. Then rank | `ceil(min(N, 1000) / 100)`, at most 10 |

- **The blocks as a chain (measured).** Each block starts from the last id of the block before: `offset_id` = that id, `add_offset` = the comments to skip. New comments then don't move the blocks. `offset_id_offset` in the answer gives the rank of that id, and so says where the block *before* really was, without a further request.
- **The last block** has nothing after it that confirms it. Ask for 100 there instead of 20: at the end of the thread only the 20 that are left come back, anywhere else more. Counting rank + 20 = N proves nothing, because that rank is only the one asked for. **Concluded** from the measured cut at the end.
- **Most reactions:** the *newest* 1,000 of a longer thread leave out the comments that got the most reactions. Reading the *oldest* 1,000 costs the same: begin at rank N - 1,000 and read on.
- **Evenly by number isn't evenly by time.** In the longest thread, three of the five blocks would lie in the first hour.
- **If a block lands wrong,** a date is no way out, see question 2. The way out is reading pages of 100 from the last good id.
- **Read on until `count` is reached or an answer is empty.** No page was shorter than asked for in the middle of a thread, but nothing promises this.

## Errors

| Error | Meaning | What the fetch does |
|---|---|---|
| `MSG_ID_INVALID` | no comment section under this id (**measured**). Probably also a post deleted or closed since the walk | list the post. If it had a number of comments when it was read, "deleted or closed since", otherwise "no comments" |
| `CHANNEL_PRIVATE` | the group can't be read without joining (**documented**) | list the post with the reason |
| `CHANNEL_INVALID`, `PEER_ID_INVALID`, `TOPIC_ID_INVALID` | wrong or outdated channel or thread (**documented**) | list the post with the reason |
| `FLOOD_WAIT_x` | wait x seconds. None came in 40 requests at one per 1.1 seconds | the same handling as the walk |
| `AUTH_KEY_DUPLICATED` | one session sent requests over two connections at once. Telegram has already ended the login (**documented**) | stop. The user has to log in again |
| `AUTH_KEY_UNREGISTERED`, `SESSION_REVOKED`, `SESSION_EXPIRED` | the login has ended (**documented**) | stop |

Two things about the package matter here (**Package**):

- By default it sleeps through waiting times of up to 60 seconds and repeats the request itself. A counter of requests around the package doesn't see this.
- It stores the option `autoReconnect: false` and never reads it. After a lost connection it reconnects and calls `getMe` by itself.

## What the fake Telegram must imitate

As measured:

- At most 100 comments in an answer, whatever was asked for, newest first.
- The window rule of question 2, cut off at both ends. `count` in every answer. `offset_id_offset` as the rank of the offset, missing when that is 0.
- Ids with gaps of very different sizes, and most comments soon after the post with a few much later.
- No copy of the post in the answer or in `count`.
- `reply_to` with and without `reply_to_top_id`, an answer to a comment that is gone, a `quote_text`.
- No `replies` and no `views` on a comment, `reactions` without results, an `edit_date` without a changed text.
- Senders: people, deleted accounts, bots, other channels, and no `from_id` with a `post_author`.
- Names in `users` (also of people who only reacted), `chats`, `recent_reactions`, `recent_repliers`, `top_reactors`, `post_author`, and account numbers in `entities`, for the privacy oracle.
- An empty thread with `count` 0, `MSG_ID_INVALID` for a post without a comment section, an album whose field is on one part only.
- Two posts of one channel in two groups, with the same comment id in both.

As documented or cautious, not measured:

- A page shorter than asked for in the middle of a thread.
- `CHANNEL_PRIVATE` for a group, `MSG_ID_INVALID` for a deleted post.
- `from_id` with the group's id for an anonymous admin, and with the channel's id for the channel itself.
- Comments that arrive or disappear between two requests.

## What this changes in spec #69

1. **Number of replies:** Telegram gives none. It becomes "answers among the comments read". Complete only when the whole thread was read.
2. **Most reactions:** the first 1,000 of a thread should be the oldest, not the newest. That is where the reactions are.
3. **Spread up to 100 comments** costs one request and not five.
4. **Most comments answer another comment.** Judged against the post alone, "exactly right" gets the wrong meaning. The judgement needs the comment it answers.
5. **The message id of a comment** has to be stored for the link: `t.me/<channel>/<post>?comment=<id>`. It is unique only together with its post.
6. **Names sit in many places** of an answer. Only the counts and the keyed number of the sender are kept.
7. **Senders aren't always people.** Channels and bots write comments too, and some comments have no sender.
8. **Threads differ a lot between channels.** Half of the posts with comments open had five or fewer in D, and more than 75 in R1 and P1. Shares and warnings need a smallest number of comments.
