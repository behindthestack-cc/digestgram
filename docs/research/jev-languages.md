# How well Jev judges posts in Persian and Russian

Measured on 2026-12-24 for spec #66, on stored runs from early December 2026. The app's defaults were `typesafe/jev-1.14`, relevance threshold 0.55 and signal threshold 0.35.

## Result

| | Persian | Russian |
|---|---|---|
| Relevant posts missed at the default | **50%** (43–64%) | **15%** (12–22%) |
| Irrelevant posts among the kept | 72% (65–78%) | 17% (13–24%) |
| Recommended relevance threshold | **0.25** | **0.55** (no change) |
| Recommended signal threshold | **0.25** | **0.35** (no change) |
| Relevant posts missed with it | 11% (7–30%) | 15% (12–22%) |
| Kept per 1,000 posts, default → recommended | 193 → 413 | 289 |
| Irrelevant ones among them | 139 → 317 | 51 |

Brackets are 90% ranges.

1. **In the Persian collection Jev misses half of the relevant posts**, and lowering the relevance threshold alone doesn't repair it. At every relevance threshold, signal 0.35 still drops 38% or more. Both thresholds have to go down.
2. **The Persian language doesn't seem to be the reason.** With the same posts translated into English, Jev did no better: 48% missed against 40% for the Persian originals asked at the same time. The likely reason is the topic: a narrow question inside a field that nearly every post in the collection is about. In Russian, too, the two projects differ more from each other than the two criteria languages do.
3. **The language of the criteria hardly matters.** English criteria miss 6 points less than Persian ones (−13 to 0) and 3 points less than Russian ones (−6 to 0), with about the same share of irrelevant posts. Translating the user's criteria isn't worth building.
4. **`typesafe/jev-1.16` is better and costs half as much.** At the default thresholds it misses 31% (25–49%) in Persian and 7% (5–14%) in Russian, and keeps about as many irrelevant posts or fewer.

## Recommendation

By the rule in the spec (more than a third missed: lower the thresholds until less than a fifth is missed):

- **Russian: keep 0.55 and 0.35.**
- **Persian: 0.25 and 0.25** for new selections. The price: of 1,000 posts it keeps 220 more, and 178 of those are irrelevant. The share of irrelevant posts hardly moves, from 72% to 77%.
- **What the app may say:** that Jev missed about half of the relevant posts in the one Persian collection it was measured on. It should not say that Jev is weak in Persian, because the test with translated posts speaks against that.
- **Don't expect the values to carry over to another Persian topic.** They fit one project. The preview of a selection, with posts from both sides of the line, is the better tool, in any language.
- **Lower the values for selections only, not for the walk.** The walk's expansion gate counts surviving posts, so lower thresholds there would also send it into more channels.
- **Consider moving to `typesafe/jev-1.16`.** The values above belong to 1.14. With 1.16 the Persian default just passes the rule, and to miss less than a fifth it takes 0.3 and 0.15 (18% missed, 336 of 1,000 kept, 248 of them irrelevant). At 0.25 and 0.25 it would miss 27%, so the thresholds must change together with the model.

## Method

`scripts/jev-languages.ts` does all of this. It reads posts through the database module and opens the database read-only.

1. **Posts.** All posts in the language that passed the prefilter and have an answer from Jev, each once, although runs of one project repeat posts. Persian: 5,441 posts from one project. Russian: 356 posts from two projects.
2. **Sample.** Spread evenly over the ten tenths of Jev's relevance scale, drawn by a hash with a fixed seed. Persian: 300 posts. Russian: all 356, so there the even spread doesn't apply.
3. **The strong model** gets one post and the criteria, in the words of the request that the app builds for Jev, and never Jev's answer. It gets the whole post, while Jev reads only the first 900 characters. A post counts as relevant when the model says so and no filter rule names it.
4. **Numbers.** Every judged post is weighted by the number of stored posts in its tenth of the scale. The ranges come from a Bayesian bootstrap inside each tenth, with half a relevant and half an irrelevant post added to each. So a range allows for relevant posts among the low scores that the sample didn't hit, and it can reach further up than down.
5. **Thresholds** are applied by the function the walk uses (`applyThresholds`). It reproduces all 5,797 stored verdicts.
6. **Asked again.** Jev judged the sampled posts again with English criteria, with criteria in the posts' language and, for Persian, with the posts in English (translated by `openai/gpt-6-luna`).

### The strong model

`google/gemini-3.8-flash`, reasoning effort low, 0.825 USD per million input tokens and 4.125 per million output tokens. It comes from another maker than Jev and works in both languages. Larger models such as `anthropic/claude-sonnet-5.6` or `openai/gpt-6.2-sol` (2 and 10 USD) would have broken the limit of 1 USD. I found no published comparison of the current models in Persian, so its quality was checked by reading.

**It had one systematic fault.** It took news after its training for fiction ("fake", "April Fools' joke") and called it irrelevant. The prompt now says that posts may be newer than its training data. The 40 posts whose notes showed such doubt were judged again, and 10 verdicts changed. As a control, 60 other posts were judged again too, and 3 changed. The other 556 verdicts come from the first prompt. The numbers here include all corrections.

### The third opinion

I read 74 disagreements without being told who had said what: 40 Persian and 34 Russian. I am the analyst of this measurement, a language model (Claude Opus) and not a native speaker, so this is a third opinion and not the truth.

| | Persian | Russian |
|---|---|---|
| Strong model right, all that were read | 33 of 40 | 25 of 34 |
| After the correction of the prompt, those still in disagreement | 33 of 40 | 24 of 28 |
| … relevant for the strong model, dropped by Jev | 14 of 18 | 10 of 11 |
| … irrelevant for the strong model, kept by Jev | 19 of 22 | 14 of 17 |

If only the confirmed share of the disagreements counts, Jev misses 37% in Persian at the default and 6% with the recommended thresholds, and 13% in Russian. The verdicts of the rule stay the same.

## Numbers

### Persian: relevant posts missed / irrelevant posts kept per 1,000

| Relevance threshold | Signal 0 | Signal 0.15 | Signal 0.2 | Signal 0.25 | Signal 0.3 | Signal 0.35 |
|---|---|---|---|---|---|---|
| 0.2 | 3% / 405 | 3% / 393 | 3% / 365 | 11% / 334 | 24% / 255 | 38% / 206 |
| 0.25 | 7% / 350 | 7% / 342 | 7% / 327 | **11% / 317** | 24% / 255 | 38% / 206 |
| 0.3 | 22% / 295 | 22% / 295 | 22% / 289 | 22% / 283 | 27% / 243 | 42% / 206 |
| 0.35 | 22% / 250 | 22% / 250 | 22% / 250 | 22% / 250 | 27% / 228 | 42% / 200 |
| 0.4 | 31% / 217 | 31% / 217 | 31% / 217 | 31% / 217 | 33% / 204 | 42% / 188 |
| 0.45 | 35% / 208 | 35% / 208 | 35% / 208 | 35% / 208 | 35% / 197 | 42% / 183 |
| 0.55 | 46% / 146 | 46% / 146 | 46% / 146 | 46% / 146 | 46% / 139 | **50% / 139** |

11% of all posts are relevant (9–15%). A relevant post scores above an irrelevant one in 83% of the pairs (73–85%). Jev and the strong model agree on 81% of all posts at the default and on 67% with the recommendation.

### Russian, signal threshold 0.35

| Relevance threshold | Relevant posts missed | Irrelevant among the kept | Kept per 1,000 | Irrelevant kept per 1,000 | Agreement |
|---|---|---|---|---|---|
| 0.3 | 4% (3–10%) | 24% (20–31%) | 357 | 87 | 90% |
| 0.4 | 9% (7–15%) | 24% (19–30%) | 334 | 79 | 90% |
| 0.5 | 11% (9–17%) | 21% (16–28%) | 317 | 67 | 90% |
| **0.55** | 15% (12–22%) | 17% (13–24%) | 289 | 51 | 91% |
| 0.6 | 20% (17–27%) | 17% (12–24%) | 270 | 45 | 90% |
| 0.7 | 27% (24–33%) | 16% (11–23%) | 244 | 39 | 88% |

28% of all posts are relevant (26–31%), and a relevant post scores above an irrelevant one in 96% of the pairs (93–96%).

### Which test loses the relevant posts

Counted at the first test a post fails:

| | Relevance | Signal | Kind |
|---|---|---|---|
| Persian, 0.55 and 0.35 | 46% | 4% | 0% |
| Persian, 0.25 and 0.25 | 4% | 4% | 3% |
| Russian, 0.55 and 0.35 | 15% | 0% | 0% |

At the default, signal looks harmless, because the posts it would drop have already failed on relevance. It becomes the limit as soon as the relevance threshold goes down. The dropped kinds (promotion, off topic) lose almost nothing.

That Jev reads only 900 characters isn't the main cause either: in Persian it misses 48% (41–67%) of the relevant posts it read whole and 54% (46–73%) of those it read cut off.

### Criteria, translation and the newer model, at the default thresholds

| | Persian: missed | Irrelevant among the kept | Russian: missed | Irrelevant among the kept |
|---|---|---|---|---|
| Jev 1.14, stored run | 50% (43–64%) | 72% | 15% (12–22%) | 17% |
| Jev 1.14 again, criteria as written | 40% (33–56%) | 71% | 17% (14–24%) | 19% |
| Jev 1.14, English criteria | 40% (33–56%) | 71% | 15% (12–21%) | 18% |
| Jev 1.14, criteria in the posts' language | 47% (39–62%) | 68% | 18% (15–25%) | 16% |
| Jev 1.14, posts and criteria in English | 48% (40–62%) | 75% | not measured | not measured |
| Jev 1.16, criteria as written | 31% (25–49%) | 63% | 7% (5–14%) | 17% |

"As written" is English in the Persian project, English in one Russian project and Russian in the other.

## Limits

- **One Persian project and two Russian ones.** The ranges cover the chance in drawing posts, not another topic. This is the largest uncertainty here.
- **Jev isn't stable near the line.** Asked the same question again, with other posts in the batch, it gave the same verdict for 262 of 300 Persian posts and 339 of 356 Russian ones. In Persian the missed share moved from 50% to 40%. The sample is spread evenly over the scores, so it holds more borderline posts than a real run does.
- **Few low-scoring posts carry much weight in Persian.** One relevant post among the 31 judged between 0.2 and 0.3 stands for 23 stored ones. That is why the range for the recommendation reaches 30%, above the fifth that the rule asks for.
- **The thresholds were chosen on the same sample that measures them**, which flatters them a little. The second set of answers supports them: 3% missed (2–21%).
- **The Russian sample is small.** It holds 356 posts, 100 of them relevant. One of the two projects has only 12% relevant posts, so its own numbers say little.
- **The translated posts are a model's translation**, and an English text over 900 characters was cut once more. A small loss from the language could hide there, a large one could not.
- **Agreements were not read.** If Jev and the strong model make the same mistake, it doesn't show.
- **"Relevant" is one model's reading of the criteria.** In Persian many disagreements are about how wide the topic is meant, and a user may draw that line elsewhere.

## Repeating it

A first run cost about 0.33 USD for each language, another decision model on the same posts about 0.01 USD, and the translated posts about 0.04 USD. The whole measurement with all trials cost 0.83 USD.

```bash
npx tsx scripts/jev-languages.ts --db <copy.sqlite> --language fa --out <folder> --jev typesafe/jev-1.14 --posts 5 --estimate
npx tsx scripts/jev-languages.ts --db <copy.sqlite> --language fa --out <folder> --jev typesafe/jev-1.14
npx tsx scripts/jev-languages.ts --db <copy.sqlite> --language fa --out <folder> --jev typesafe/jev-1.16
npx tsx scripts/jev-languages.ts --db <copy.sqlite> --language fa --out <folder> --jev typesafe/jev-1.14 --translate-posts openai/gpt-6-luna
```

The commands name the model of the stored runs, because without `--jev` the script asks the one in the config, by now 1.16. The folder keeps every answer, so a further run pays only for what is new, and another decision model is compared on the same posts and verdicts. The files hold post text: keep the folder out of the repository.
