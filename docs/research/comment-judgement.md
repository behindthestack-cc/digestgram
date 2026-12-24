# How far does Jev's judgement of comments in Persian and Russian agree with a strong model's?

Measurement for spec #69, ticket #124. Jev says of each comment whether it takes the post's side
(support, oppose, mixed or unrelated) and whether it is hostile or hateful. For posts, the same
question about other languages is answered in [jev-languages.md](jev-languages.md).

## What was asked

The same comments were judged twice, each with the text of its post and of the comment it answers:

- by Jev, in exactly the requests the app sends;
- by a strong model, with the same questions, definitions and choices, a few comments at a time, and
  asked for answers only.

## The sample

200 comments, half Persian and half Russian, under three posts of two channels: the Russian ones under
one post, the Persian ones under two posts of one channel. Each post has one topic. Names, links and
long numbers were replaced by placeholders before the comments were judged. Where a comment has no
comment that it answers in the sample, it answers the post or a comment that is missing; the sample
doesn't say which.

The comments themselves are not in this repository and are deleted. What is kept names a comment by a
number and holds no text.

## The runs

Three runs had a strong model judge all comments. The first three rows compare Jev with the strong model
of the same run.

| Run | Jev's wording | Strong model | Same stance | kappa | Same on hostile | kappa | Opposite sides, where both took one |
|---|---|---|---|---|---|---|---|
| 1 | 2 | `google/gemini-3.8-flash` | 172 of 200 (86 %) | 0.66 | 190 of 200 (95 %) | 0.78 | 12 of 42 |
| 2 | 3 | `google/gemini-3.8-flash` | 160 of 200 (80 %) | 0.48 | 183 of 200 (92 %) | 0.63 | 17 of 35 |
| 3 | 3 | `minimax/minimax-m3.1-flash`, the app's reader model | 146 of 190 (77 %) | 0.51 | 171 of 190 (90 %) | 0.50 | 14 of 42 |
| 4 | 4 | none: compared with runs 1 and 2 | 164 of 186 (88 %) | 0.70 | 175 of 186 (94 %) | 0.73 | 6 of 37 |

In run 3 the answer about the same 10 comments came back empty twice, so that model said nothing of them. The last column is the
weak point in every run: when both say that a comment takes a side, they often name opposite sides.

**Wording 3 was tried and dropped.** It added rules for judging a comment's stance on the post and not on
the people the post speaks of. Under one short, ironic post Jev then turned most sides round: where a
post can be read in two ways, the rules made every answer hang on the one reading. Wording 4 is wording 2
and one sentence more, about a bare "+" under a post.

**Run 4 asks Jev alone.** It is compared with the stable verdicts of the strong model: the comments about
whose stance it said the same in runs 1 and 2, 186 of 200. Before the run it was decided that wording 4
stays if Jev says the same as that reference on at least 163 of them, with at most 9 opposite sides. It did
on 164, with 6.

The answers of one model are not fixed: asked a second time, Jev gave the same stance for only 186 of the
200 comments. A difference of a few comments between two runs says nothing. All runs together cost
0.13 USD.

## How to read it

- **Agreement, not accuracy.** No person checked the answers. The reference is another model, not a
  person, and neither model is the truth.
- **Chosen and measured on the same comments.** The wording of the questions, and the confidence below
  which the app calls a stance "unsure" (0.6, for the stance only), were chosen on the same 200 comments
  they are measured on. The numbers will look a little better than on new comments.
- **Compared where the reference is steady.** The 14 comments about whose stance the strong model
  changed its mind are left out, and they are probably the harder ones, so the agreement of run 4 looks
  better than it is. With them, Jev gave the same stance as run 1 on 171 of 200 (86 %) and as run 2 on
  169 of 200 (85 %).
- **What "unsure" leaves out.** The limit falls mostly on the comments where Jev takes a side (see the
  report, "Stance by Jev's confidence"), so a page probably shows fewer for and against as sure than there
  are.
- **A trial, not a result about a language.** Three posts are too few for that. Another topic, another
  channel or another week can give other numbers.
- The page of a comment set says for comments in these languages that the judgement was only tried on
  a small sample and that for and against can be mixed up. It says it more strongly where the two agreed
  on less than 70 % or with a kappa below 0.4, for stance and for hostility each on its own.

## The report

Run 4, whose numbers the app uses.

<!-- report:start (the report.md of scripts/comment-judgement.ts for run 4, one heading level down) -->

**This rests on 186 comments under three posts of two channels, one topic each.** It can show whether the judging works at all on such comments. It says nothing about a language.

**The side a comment takes is the weak point to look at.** Of 186 comments with a stance from both, both took a side (support or oppose) on 37: the same side on 31, opposite sides on 6.

Jev (`typesafe/jev-1.16`, wording 4 of the questions) is compared with what a strong model said about the same comments in two earlier runs (`google/gemini-3.8-flash`, wording 2; `google/gemini-3.8-flash`, wording 3). The reference is 186 of 200 comments: the stable ones, about whose stance those runs all say the same. What they say of hostility is taken from the first of them. It is another model and no person. Jev counts a comment as hostile from a probability of 0.5.

Kappa is the agreement beyond chance: 1 when the two always say the same, 0 when they agree no more often than two judges who choose at random, each as often as these do; under 0.4 is weak.

14 of the 200 comments of the sample are not counted: without words, without a usable answer, or not in the reference.

### Stance towards the post

| Language | the same | share (95 % range) | kappa |
|---|---|---|---|
| Persian | 74 of 93 | 80 % (70 to 87 %) | 0.60 |
| Russian | 90 of 93 | 97 % (91 to 99 %) | 0.87 |
| all comments | 164 of 186 | 88 % (83 to 92 %) | 0.70 |

| Post | the same | share (95 % range) | kappa |
|---|---|---|---|
| post 1 (Russian) | 90 of 93 | 97 % (91 to 99 %) | 0.87 |
| post 2 (Persian) | 36 of 48 | 75 % (61 to 85 %) | 0.61 |
| post 3 (Persian) | 38 of 45 | 84 % (71 to 92 %) | 0.34 |

Who said what, Persian:

| Jev ↓ · strong model → | support | oppose | mixed | unrelated |
|---|---|---|---|---|
| support | 7 | 4 | 0 | 4 |
| oppose | 2 | 13 | 0 | 4 |
| mixed | 0 | 0 | 0 | 0 |
| unrelated | 2 | 3 | 0 | 54 |

Who said what, Russian:

| Jev ↓ · strong model → | support | oppose | mixed | unrelated |
|---|---|---|---|---|
| support | 7 | 0 | 0 | 1 |
| oppose | 0 | 4 | 0 | 2 |
| mixed | 0 | 0 | 0 | 0 |
| unrelated | 0 | 0 | 0 | 79 |

### Hostile or hateful

| Language | the same | share (95 % range) | kappa |
|---|---|---|---|
| Persian | 82 of 93 | 88 % (80 to 93 %) | 0.66 |
| Russian | 93 of 93 | 100 % (96 to 100 %) | 1.00 |
| all comments | 175 of 186 | 94 % (90 to 97 %) | 0.73 |

| Post | the same | share (95 % range) | kappa |
|---|---|---|---|
| post 1 (Russian) | 93 of 93 | 100 % (96 to 100 %) | 1.00 |
| post 2 (Persian) | 42 of 48 | 88 % (75 to 94 %) | 0.59 |
| post 3 (Persian) | 40 of 45 | 89 % (77 to 95 %) | 0.71 |

Who said what, Persian:

| Jev ↓ · strong model → | hostile | not hostile |
|---|---|---|
| hostile | 15 | 5 |
| not hostile | 6 | 67 |

Who said what, Russian:

| Jev ↓ · strong model → | hostile | not hostile |
|---|---|---|
| hostile | 3 | 0 |
| not hostile | 0 | 90 |

### Stance by Jev’s confidence

Jev says how confident it is of a stance. Each row counts only the comments where that was at least the limit.

| Jev’s confidence at least | comments left | the same stance | Jev takes a side | both take a side: the same | opposite |
|---|---|---|---|---|---|
| 0 | 186 | 164 of 186 (88 %) | 48 | 31 | 6 |
| 0.3 | 177 | 160 of 177 (90 %) | 42 | 30 | 5 |
| 0.4 | 159 | 147 of 159 (92 %) | 30 | 22 | 3 |
| 0.5 | 137 | 134 of 137 (98 %) | 17 | 15 | 0 |
| 0.6 | 128 | 125 of 128 (98 %) | 13 | 11 | 0 |
| 0.7 | 114 | 113 of 114 (99 %) | 8 | 7 | 0 |
| 0.8 | 107 | 107 of 107 (100 %) | 7 | 7 | 0 |
| 0.9 | 83 | 83 of 83 (100 %) | 6 | 6 | 0 |

Under 0.6, where the app says “unsure”, are 35 of the 48 comments where Jev takes a side, and 23 of the 138 others. So there are probably more for and against than a page shows as sure.

### With which comments they differ

Of the comments of a kind that both answered, on how many they did not say the same. A kind holds few comments, so read a difference between two rows as a hint at most.

| Kind of comment | Persian: stance | Persian: hostile | Russian: stance | Russian: hostile |
|---|---|---|---|---|
| length: up to 20 characters | 3 of 22 (14 %) | 0 of 22 (0 %) | 2 of 19 | 0 of 19 |
| length: 21 to 80 | 11 of 42 (26 %) | 7 of 42 (17 %) | 1 of 52 (2 %) | 0 of 52 (0 %) |
| length: 81 to 300 | 4 of 21 (19 %) | 2 of 21 (10 %) | 0 of 21 (0 %) | 0 of 21 (0 %) |
| length: over 300 | 1 of 8 | 2 of 8 | 0 of 1 | 0 of 1 |
| answers another comment | 12 of 68 (18 %) | 6 of 68 (9 %) | 2 of 59 (3 %) | 0 of 59 (0 %) |
| answers the post, or a comment that wasn’t in the file | 7 of 25 (28 %) | 5 of 25 (20 %) | 1 of 34 (3 %) | 0 of 34 (0 %) |
| emoji only | 1 of 2 | 0 of 2 | 0 of 1 | 0 of 1 |
| has a question mark | 4 of 14 | 1 of 14 | 1 of 16 | 0 of 16 |

<!-- report:end -->

## Doing it again

```sh
npx tsx scripts/comment-judgement.ts --in <sample.jsonl> --out <folder outside the repository> --estimate
npx tsx scripts/comment-judgement.ts --in <sample.jsonl> --out <folder outside the repository>
npx tsx scripts/comment-judgement.ts --out <that folder> --report-only   # again from the answers, without a request
npx tsx scripts/comment-judgement.ts --in <sample.jsonl> --out <a new folder> \
  --reference <run 1>/answers.json <run 2>/answers.json                   # Jev alone, against earlier strong verdicts
cp <that folder>/summary.json src/shared/commentMeasurement.json          # what the app's page says, then update the report above
```
