# Digestgram

Digestgram writes digests of a Telegram channel bubble by walking Telegram's similar-channels graph and filtering posts at every step.

## Language

### The walk

**Level**:
The channels whose posts are read at one depth of the walk; the expansion gate judges them together.
_Avoid_: hop, layer, ring

### Filtering

**Surviving post**:
A post that passed both the prefilter and Jev, and so may reach the digest.
_Avoid_: kept post, post after Jev ("kept" is only a per-stage verb: the prefilter keeps a post, Jev keeps a post)

### The expansion gate

**Expansion gate**:
The per-channel test that decides whether a channel's similar channels are requested, based on its surviving posts and its channel score.
_Avoid_: gate check, channel filter

**Channel score**:
A 0..1 measure of how relevant and signal-rich a channel's posts are, damped for channels with few surviving posts.
_Avoid_: channel rating, relevance score

**Gate sample**:
The first classified posts of a channel, up to a fixed number, from which its channel score is measured. It includes posts Jev dropped, on purpose: it measures the channel, not only its survivors.
_Avoid_: scoring window

**Gated out**:
A channel that failed the expansion gate: too few surviving posts, or a channel score below the threshold.
_Avoid_: using it for a channel that passed the gate but was not expanded (that is Expansion refused)

**Expansion refused**:
A channel that passed the expansion gate but that the walk could not or would not expand, such as one with no public username, one met after the join cap was reached, or one whose similar channels could not be fetched.
_Avoid_: gated out, held back
