# Which cheap model reads the posts Jev is unsure about

Measured on 2026-12-24 for spec #68, on the posts and verdicts of [the Jev language measurement](jev-languages.md). The scope check lets a stronger model read up to 60 unclear posts and may spend about 0.015 USD on it, so 0.00025 USD per post. The strong model of that measurement costs about 0.001.

## Recommendation

**`deepseek/deepseek-v4.1-flash-1214`, reasoning effort low, 10 posts per request.** 60 posts cost about 0.005 USD and take about 15 seconds. Within the 0.015 USD, about 180 posts would fit.

How sure this is:

- **Sure:** reading for this price works, at a third of the budget. The model must think a little: without thinking, the readers miss about half.
- **Fairly sure:** in Russian it is good enough. It misses 8–15% of the relevant posts.
- **Not sure:** in Persian it misses 30–41%. That is far from the strong model, and no candidate was clearly better.
- **Weak:** the choice between this model and `openai/gpt-6-luna` (effort low, one post per request, 0.00011 USD). Their ranges overlap widely. DeepSeek is cheaper and faster, and unlike Luna it doesn't get worse when posts share a request.

With the chat models on a Claude subscription the second model is `claude-sonnet-5-5`: [On the Claude subscription](#on-the-claude-subscription).

## Result

Unclear posts, against the strong model. Brackets are 90% ranges. "Missed": relevant posts called irrelevant. "False": irrelevant posts called relevant. The recommended way was asked twice, with the posts in another order.

| | Persian: missed | False | Agreement | Russian: missed | False | Agreement |
|---|---|---|---|---|---|---|
| **DeepSeek, 10 per request** | **30%** (21–51%) | 9% (6–13%) | 88% (83–91%) | **8%** (4–24%) | 18% (13–26%) | 84% (76–88%) |
| … asked again | 41% (30–61%) | 10% (7–14%) | 86% (80–89%) | 15% (9–32%) | 21% (15–28%) | 81% (73–84%) |
| DeepSeek, 5 per request | 45% (33–65%) | 9% (6–12%) | 86% (81–89%) | 12% (7–29%) | 14% (10–21%) | 86% (80–90%) |
| DeepSeek, 1 per request | 50% (39–70%) | 7% (4–10%) | 87% (82–90%) | 8% (4–24%) | 15% (11–22%) | 86% (80–90%) |
| Luna, 1 per request | 37% (27–57%) | 9% (6–14%) | 87% (81–90%) | 15% (9–34%) | 13% (9–20%) | 86% (79–90%) |
| Luna, 10 per request | 56% (44–74%) | 10% (7–13%) | 84% (79–87%) | 15% (10–33%) | 15% (10–22%) | 85% (78–88%) |
| For comparison: Jev 1.16 alone, threshold 0.55 | 33% (23–53%) | 21% (17–26%) | 77% (71–81%) | 19% (11–37%) | 21% (15–28%) | 80% (72–84%) |

| | USD per post, as billed | Time for 60 posts | Posts without a usable answer |
|---|---|---|---|
| DeepSeek, 10 per request | 0.000063–0.000083 | 16 s | 0 of 614 |
| DeepSeek, 5 per request | 0.000065 | 15 s | 0 of 292 |
| DeepSeek, 1 per request | 0.000082 | 21 s | 0 of 322 |
| Luna, 1 per request | 0.000111 | 28 s | 0 of 322 |
| Luna, 10 per request | 0.000048 | 6 s | 0 of 322 |

**Against the third opinion** (a language model that read the disagreements of the earlier measurement, not a native speaker):

- Counting its verdict where there is one, the recommended way misses 25% and 42% in Persian and 11% and 15% in Russian.
- On the 59 unclear posts it read, the strong model agrees with it in 28 of 33 (Persian) and 23 of 26 (Russian). The recommended way does in 23 and 20 of 33, and in 22 and 23 of 26. Jev alone does in 19 and 20.

**Batching** changes about as much as asking again. With 10 posts per request DeepSeek gave the same verdict as with one in 257 and 259 of 292 posts, and its two runs with 10 agree in 260. DeepSeek didn't get worse, Luna did in Persian.

**Under the range** (30 posts with a relevance below 0.15): the strong model finds none relevant, and DeepSeek calls none relevant.

## The candidates

Five makers, tried on 60 unclear posts (per language 12 relevant and 18 irrelevant). Counts, not weighted.

| Model, effort | Posts per request | USD per post | Missed, fa / ru (of 12) | False, fa / ru (of 18) |
|---|---|---|---|---|
| `deepseek/deepseek-v4.1-flash-1214`, low | 1 | 0.000082 | 5 / 0 | 1 / 2 |
| the same, none | 1 | 0.000041 | 9 / 1 | 1 / 5 |
| `openai/gpt-6-luna`, low | 1 | 0.000111 | 4 / 1 | 2 / 2 |
| the same, none | 1 | 0.000069 | 9 / 4 | 1 / 1 |
| `google/gemini-3.1-flash-lite`, minimal | 1 | 0.000171 | 1 / 5 | 4 / 2 |
| the same | 10 | 0.000065 | 1 / 8 | 7 / 0 |
| `anthropic/claude-haiku-5.5`, low | 1 | 0.000126 | 4 / 8 | 3 / 0 |
| the same, none | 1 | 0.000101 | 3 / 9 | 3 / 0 |
| `minimax/minimax-m3.1-flash`, low (the app's filter model) | 1 | 0.000092 | 10 / 5 | 1 / 0 |
| `google/gemini-3.8-flash`, low (the strong model, asked this way) | 10 | 0.000190 | 7 / 7 | 0 / 0 |

**The line between relevant and not is soft.** The strong model itself, asked the short way, rejects more than half of the posts it had called relevant when it read them alone and gave its reason, signal and kind. So the numbers above measure agreement with one way of asking, and a part of every "missed" is the question's form and not the model's.

## Systematic faults

From 21 disagreements of the recommended way, read by the analyst (a language model, not a native speaker):

1. **It reads a wide topic narrowly** (Persian, 8 posts read). News that touches one listed part of the topic without naming its main subject is dropped. By the third opinion the reader was right in 3 of 7 of them.
2. **It takes the field of the channel or the post for the topic** (both languages). Posts from the right field that aren't about the topic pass.
3. **It overlooks "substantive"**: bare headings, slogans, anecdotes and announcements without content pass.

## For the scope check

- **The reader overcounts.** Of the unclear posts it calls 124–158 relevant for every 100 that the strong model calls relevant, because there are many more irrelevant ones to be wrong about. An estimate of left-out posts made from its answers is high by that much. Jev alone at 0.55 calls 150–200.
- **The strong model in the short form is no way out.** With 10 posts per request it fits the price, but then it isn't the same reader (last row above).
- **The model id is a dated snapshot**, ten days old on the day of the measurement. Its billed price varied between runs, with the provider that OpenRouter picks.

- **In the app (#147), one real try:** 110 posts in 11 requests took 41,642 tokens in and 16,392 out, nearly all thinking (about 150 a post), and were billed 0.0084 USD. The listed price (0.02 and 0.10 USD per million tokens, the cheapest provider's) gives 0.0025 for that: the app counts a reading as 3.4 times the listed price. Of the nine "yes" answers, read one by one by a stronger model (Claude Opus 5.6) and by no human, three were right, two debatable and four wrong, while the sum fitted the rates above. So the app never presents a single verdict as settled.

## On the Claude subscription

Measured on 2026-12-29 for spec #174, where Claude Code asks the chat models and the user's plan pays for them.

### Recommendation

**`claude-sonnet-5-5`, reasoning effort low, 10 posts per request.** Claude Haiku 5.5 was the candidate to take DeepSeek's place and is clearly worse. A reading has no price there, so its size is limited by a number of posts instead of dollars: at most 60 per check, and 300 where the user starts a larger sample.

How sure this is:

- **Sure:** Haiku is worse in Persian. It calls 3 to 4 times too many posts relevant, also through OpenRouter.
- **Not shown:** that Sonnet is as good as DeepSeek. Its agreement is 2 to 5 points lower each time, the ranges overlap, and its two Russian runs differ much (21% and 43% missed). It is good enough, and the better of the two Claude models.
- No Persian or Russian post went to a third opinion this time.

### Result

The same database, project questions and script as above, with the strong model's verdicts asked anew. That is why DeepSeek's numbers differ from those above. 172 Persian unclear posts (22 relevant) and 118 Russian (28 relevant), effort low, 10 posts per request, each model on the subscription and DeepSeek asked twice. Against the strong model; brackets are 90% ranges.

| | Persian: missed | False | Agreement | Russian: missed | False | Agreement |
|---|---|---|---|---|---|---|
| DeepSeek | 41% (30–64%) | 6% (4–10%) | 90% (85–92%) | 18% (11–36%) | 11% (7–17%) | 87% (81–90%) |
| … asked again | 43% (31–66%) | 8% (5–12%) | 88% (83–91%) | 14% (8–31%) | 14% (10–21%) | 86% (79–89%) |
| Haiku 5.5, subscription | 28% (17–51%) | 29% (23–35%) | 72% (65–76%) | 18% (11–35%) | 19% (13–26%) | 81% (74–86%) |
| … asked again | 18% (9–40%) | 38% (31–45%) | 64% (57–70%) | 14% (7–30%) | 40% (32–48%) | 66% (59–73%) |
| **Sonnet 5.5, subscription** | 38% (26–60%) | 12% (9–17%) | 85% (79–88%) | 21% (14–39%) | 13% (9–20%) | 85% (77–88%) |
| … asked again | 25% (16–49%) | 13% (9–17%) | 86% (80–89%) | 43% (32–61%) | 11% (7–17%) | 81% (74–85%) |
| Haiku 5.5 through OpenRouter | 11% (5–33%) | 35% (28–41%) | 68% (61–73%) | 18% (11–35%) | 19% (13–26%) | 81% (74–86%) |
| Jev alone, threshold 0.55 | 35% (24–58%) | 21% (17–26%) | 77% (72–81%) | 25% (17–43%) | 13% (9–20%) | 84% (77–87%) |

Called relevant for every 100 that the strong model calls relevant (first, second time):

| | Persian | Russian |
|---|---|---|
| DeepSeek | 110, 121 | 118, 132 |
| Haiku 5.5, subscription | 303, 388 | 143, 214 |
| Sonnet 5.5, subscription | 162, 177 | 121, 93 |

| | Time for 60 posts | Seconds per request (median) | Unusable or failed |
|---|---|---|---|
| DeepSeek | 18 s, 17 s | 5.4, 6.8 | 0 |
| Haiku 5.5, subscription | 12 s, 10 s | 6.4, 5.0 | 0 |
| Sonnet 5.5, subscription | 7 s, 7 s | 2.6, 3.1 | 0 |

290 posts on Sonnet took 31 requests with 150,000 tokens in and 5,500 out. DeepSeek cost 0.000080 to 0.000084 USD per post.

To ask a model on the subscription, give the script the model's id with the prefix `claude-subscription/` (ADR 0013). `--max-usd` counts it as free.

## Method

`scripts/cheap-judge.ts` does the asking and the report; `src/server/pipeline/secondReader.ts` is the part that asks, for the app to use.

- **Posts:** the judged posts with a relevance from 0.15 to 0.65 by either Jev version (1.14 as stored, 1.16 asked with the criteria as written): 174 Persian and 118 Russian, 26 relevant in each. Numbers are weighted back to the stored posts, as in the earlier measurement.
- **The question** is Jev's own relevance question with the project's criteria, without signal and kind. The answer is true or false per post, with no reason. The reader gets up to 4,096 characters of a post.
- **The yardstick** is the strong model's verdict (relevant and not excluded). It is not the truth.

## Limits

- **26 relevant posts per language.** One post is 4 points or more, and the two runs of the same way differ by 11 points in Persian.
- **For Jev 1.16 alone there are few relevant posts** (12 Persian, 9 Russian). There the recommended way misses 39–47% and 11–22%.
- **One Persian project and two Russian ones**, and the question was each project's own criteria. The scope check asks a new question, "would this post help to answer …?", which was not measured.
- **The trial's posts are among those of the full run**, and the two finalists were chosen on them.

## Repeating it

The whole measurement cost 0.19 USD. `--answers` is the folder of the Jev language measurement, `--db` a converted copy of its database. The output names posts, so keep it out of the repository.

```bash
npx tsx scripts/cheap-judge.ts --db <copy.sqlite> --answers <folder> --out <folder> --set trial --model deepseek/deepseek-v4.1-flash-1214 --effort low --batch 10 --estimate
npx tsx scripts/cheap-judge.ts --db <copy.sqlite> --answers <folder> --out <folder> --model deepseek/deepseek-v4.1-flash-1214 --effort low --batch 10
npx tsx scripts/cheap-judge.ts --db <copy.sqlite> --answers <folder> --out <folder> --report
```
