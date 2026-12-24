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

## How to read it

- **Agreement, not accuracy.** No person checked the answers, and neither model is the truth.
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
cp <that folder>/summary.json src/shared/commentMeasurement.json          # what the app's page says
```
