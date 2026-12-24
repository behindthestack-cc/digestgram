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
| 4 | 4 | none: compared with runs 1 and 2 | see the report | | | | |

One request of run 3 came back empty, so 10 comments have no answer of that model. The last column is the
weak point in every run: when both say that a comment takes a side, they often name opposite sides.

**Wording 3 was tried and dropped.** It added rules for judging a comment's stance on the post and not on
the people the post speaks of. Under one short, ironic post Jev then turned most sides round: where a
post can be read in two ways, the rules made every answer hang on the one reading. Wording 4 is wording 2
and one sentence more, about a bare "+" under a post.

**Run 4 asks Jev alone.** It is compared with the stable verdicts of the strong model: the comments about
whose stance it said the same in runs 1 and 2, 186 of 200.

## How to read it

- **Agreement, not accuracy.** No person checked the answers. The reference is another model, not a
  person, and neither model is the truth.
- **Chosen and measured on the same comments.** The wording of the questions, and the confidence below
  which the app calls a stance "unsure" (0.6, for the stance only), were chosen on the same 200 comments
  they are measured on. The numbers will look a little better than on new comments.
- **A trial, not a result about a language.** Three posts are too few for that. Another topic, another
  channel or another week can give other numbers.
- The page of a comment set says for comments in these languages that the judgement was only tried on
  a small sample, and says it more strongly where the two agreed on less than 70 % or with a kappa
  below 0.4, for stance and for hostility each on its own.

## The report

<!-- report:start (the report.md of scripts/comment-judgement.ts goes here, one heading level down) -->
Not measured yet.
<!-- report:end -->

## Doing it again

```sh
npx tsx scripts/comment-judgement.ts --in <sample.jsonl> --out <folder outside the repository> --estimate
npx tsx scripts/comment-judgement.ts --in <sample.jsonl> --out <folder outside the repository>
npx tsx scripts/comment-judgement.ts --out <that folder> --report-only   # again from the answers, without a request
npx tsx scripts/comment-judgement.ts --in <sample.jsonl> --out <a new folder> --jev-only \
  --reference <run 1>/answers.json <run 2>/answers.json                   # Jev alone, against earlier strong verdicts
cp <that folder>/summary.json src/shared/commentMeasurement.json          # what the app's page says
```
