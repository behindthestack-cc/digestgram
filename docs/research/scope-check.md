# Does a scope check tell the truth?

**What it says is nearly always right, because it often says little.** On the question measured, a
check never said "fits" wrongly in the selections as they are, but it gave one clear result only for the
largest one, and only in 8 of 100 checks. It practically never ruled out "fits" for the three selections
that hold less than half of the matching posts: it says it isn't sure. Judging the posts it lists changes
that. With all of them judged, 4 to 6 posts, "fits" was ruled out in 68 to 95 of 100 checks, though one
clear result still came in only 7 to 12 of 100 ([#167](https://github.com/behindthestack-cc/digestgram/issues/167);
see **After judging the listed posts**). Judging doesn't repair the other weakness. Where posts that matter
get under 5 % from Jev, the check misses them, and its range is then too favourable for the selection: in
up to about a third of the checks, in more than half where every post of such a selection was asked, and in
up to about 6 of 10 where the one who judges is stricter than the second model.

**No human has judged any of the posts behind this.** The check of the check is itself a model, and a
mistake that all the models share stays unseen.

Measured for [#68](https://github.com/behindthestack-cc/digestgram/issues/68) on one stored collection of
5,496 posts past the prefilter, with one question, and on a small one of 221 posts with another.

## What was compared with what

**The truth here is what two models say when they are asked about many more posts** (Jev about every one,
the second model about every one from 0.05 up, and a random draw below), plus what a third, stronger
model (Claude Opus 5.6) said of 200 posts, read one by one, without knowing what the other two had said.
Below it is called the judge. It is not a reading of everything: the judge did not read 5,496 posts. So
this says whether the check's samples tell what asking everything would tell. It can't say what all three
miss.

The check was replayed from the stored answers, with the app's own draw, sizes, search, order of reading,
estimate and limit of cost, 500 times for each row with other seeds. The search words were asked for once
and not for each check, and no replayed request fails.

About 30 posts of the collection match the question, not the 60 to 200 expected before the start. A rare
subject is the hard case for a check.

## The posts Jev calls under 5 % likely

4,974 of the 5,496 posts stand there. The second model read 195 of them drawn at random and said "yes" to
one, which the judge, reading it afterwards and knowing the answer, would not count. The words of the
search were in 2,516 posts of this band, so what it found was close to a random draw and no aimed search.
The judge read 156 posts of the band in all, and none mattered. None of the 201 posts of the band read by
a strong model in [an earlier measurement](unclear-posts.md) mattered either. That model (Gemini 3.8
Flash) is of another maker than the judge, so the two readings aren't of one family.

That one "yes" can't be told from a right one by any check. So every table below has two readings:

- **with the band**: the one "yes" and the unread posts it may stand for are taken as matching, as if the
  second model were right;
- **without the band**: they count as not matching, as the judge reads it.

The reading without the band is the more likely one, since no post of the band mattered to the judge or to
the earlier model. The one with the band is the careful one: it shows what a check does where such posts
exist.

## The selections as they are

Of 500 checks, per 100. "Held": the true share of the matching posts that the selection has lies in the
range. "One clear result": the check names a single result. "Fits ruled out": "The question fits" is not
among the results it shows. The last two are with the band and nearly the same without it.

| Selection | True share, with / without the band | Held, with / without | One clear result | Fits ruled out |
|---|---|---|---|---|
| 2,073 posts | 98 % / 97 % | 100 / 100 | 8 | 0 |
| 1,015 posts | 64 % / 84 % | 78 / 100 | 0 | 0 |
| 157 posts | 24 % / 39 % | 75 / 99 | 0 | 0 |
| 74 posts | 13 % / 23 % | 74 / 100 | 0 | 0.4 |
| 1,000 posts drawn at random | 17 % / 16 % | 99 / 99 | 0.4 | 1.6 |
| 45 of the 221 posts | 0 % | 100 / 100 | 100 ("too little", which is right) | 100 |

No check of a selection as it is said "fits" wrongly. But a check doesn't tell the three selections that
hold less than half from a good one: it says it is not sure. That is the price of ranges that are honest
about how often the second model is wrong. With the rates assumed before this measurement, the largest
selection got a clear result in 19 of 100 checks, and the range held the truth less often (70 for the
selection of 1,015, 67 and 68 for the two small ones).

## After judging the listed posts

Beside each left-out post that the second model calls matching, a person can say whether it matters. In
the three selections that hold less than half of the matching posts, 4 to 6 posts are on that list. The
same checks were drawn again with none, half and all of the list judged. **The "person" who judged is made
up from the models' answers; no human has judged any list.** The check allows for about one wrong answer in
twenty, an assumption; the made-up persons make none.

Each value is per 100 checks, with none / half / all of the list judged. "Under 5 %" says which of the two
readings above holds. A figure from 100 checks can be off by about 6 points, at 90 of 100.

A person who says what the truth of this measurement says:

| Selection | Under 5 % | Checks | Held | One clear result | Fits ruled out |
|---|---|---|---|---|---|
| 157 posts | with | 500 | 75 / 79 / 89 | 0 / 0 / 8 | 0 / 9 / 68 |
| 157 posts | without | 500 | 99 / 99 / 98 | 0 / 1 / 10 | 0 / 10 / 73 |
| 74 posts | with | 500 | 74 / 75 / 83 | 0 / 6 / 11 | 0.4 / 38 / 93 |
| 74 posts | without | 500 | 100 / 100 / 99 | 0 / 7 / 12 | 0.4 / 38 / 94 |
| 1,000 at random | with | 500 | 99 / 100 / 100 | 0.4 / 5 / 7 | 1.6 / 37 / 91 |
| 1,000 at random | without | 500 | 99 / 100 / 100 | 0.4 / 6 / 8 | 2 / 41 / 95 |

A stricter person, who says "no" to 9 in 34 of the posts the second model says "yes" to, and whose answers
are taken as the truth:

| Selection | Under 5 % | Checks | Held | One clear result | Fits ruled out |
|---|---|---|---|---|---|
| 157 posts | with | 200 | 60 / 58 / 65 | 0 / 0 / 2 | 0 / 6 / 49 |
| 157 posts | without | 200 | 99 / 99 / 99 | 0 / 0 / 2 | 0 / 7 / 53 |
| 74 posts | with | 200 | 43 / 39 / 38 | 0 / 3 / 4 | 0.5 / 20 / 84 |
| 74 posts | without | 200 | 96 / 94 / 97 | 0 / 3 / 4 | 0.5 / 21 / 85 |

Someone who judges more strictly than the second model rules out less, and answers don't help with what Jev
hides under 5 %. In all these rows no check said "fits" wrongly, and the true result was among those shown
in 100 of 100.

The other rows, with the first person: the selections of 2,073 and 1,015 posts as they are, and all those
made for **Other true shares** below, 70 rows of 100 checks. One of them came near a limit set before the
numbers were known, so it got 200. The selection of 45 posts was not drawn with answers.

- **Without the posts under 5 %** the range held the true share in at least 97 of 100 checks in every row,
  whatever part of the list was judged, and no check said "fits" wrongly.
- **With them** it held in at least 83 with all judged, and in at least 69 with none. "Fits" was wrong in 2 of
  the 200 checks of one row (2,073 posts, the doubtful posts moved first, true share 70 %), judged or not, and
  in none elsewhere.
- The true result was among those shown in at least 98 without the posts under 5 % and 95 with them.
- One clear result stayed rare: in at most 16 of 100, with all judged.

How often "fits" was ruled out, lowest and highest of the five selections with moved posts. "Fits" is right
from a true share of 80 % on:

| True share | Without the posts under 5 %: none judged | all judged | With them: none judged | all judged |
|---|---|---|---|---|
| 25 % | 0 to 64 | 84 to 93 | 0 to 56 | 57 to 88 |
| 50 % | 0 to 21 | 40 to 46 | 0 to 12 | 4 to 49 |
| 70 % | 0 to 2 | 6 to 10 | 0 to 2 | 0 to 11 |
| 80 % | 0 | 0 to 1 | 0 | 0 to 5 |
| 90 and 95 % | 0 | 0 | 0 | 0 |

So answers help most where a selection misses much. One that holds 70 % still passes as "may fit" nearly
always.

## Other true shares

Matching posts, with their answers, were moved between the selection and what it left out, to true shares
of 25, 50, 70, 80, 90 and 95 %. The shares were changed by moving posts, not by leaving them out: fewer
than 30 matching ones would have been left.

- **Without the band** the range held the true share in at least 97 of 100 checks in every row, and no
  check said "fits" wrongly.
- **With the band** a wrong "fits" came in at most 1.2 of 100 checks, and the range held the true share in
  at least 90 of 100 in all rows but seven:

| Selection | Made how | True share | Held |
|---|---|---|---|
| 1,015 | moved | 51 % | 66 |
| 74 | as it is | 13 % | 74 |
| 157 | as it is | 24 % | 75 |
| 1,015 | as it is | 64 % | 78 |
| 157 | moved | 26 % | 79 |
| 1,015 | moved | 70 % | 85 |
| 2,073 | moved, the doubtful posts first | 51 % | 89.6 |

In each of them a wrong "fits" came in at most 0.4 of 100 checks, and the true result was among those
shown in at least 90. The misses in them all come from the band under 5 %.

Asking more posts doesn't help there. For the selection of 1,015 posts with every post asked, 40 checks:
the range held the true share in 40 of 100 with the band and in 100 without, and none said "fits" wrongly.
Asking more takes the chance out of the range, but not what Jev hides under 5 %.

## A digest's check

It asks whether the filter kept what its criteria ask for. It asks Jev nothing new and searches nothing.
On 100 made-up selections for each of twelve settings, of the size of one real selection (true shares 60,
80 and 95 %, the second model wrong as measured or at rates drawn from their spread, 200 or 350 posts
read), the range held the true share in 91 to 100 of 100 checks, "fits", "may miss" and "made for
something else" all stayed possible in 86 to 100, none gave one clear result and none said "fits"
wrongly. With the list of one selection's criteria left out of the second model's rates, it held in 96 to
100. For this reason a digest's check waits for its button: it says roughly how much was left out and
seldom decides.

## The second model

It reads after Jev and checks it, and it is often wrong about a single post. Of the posts drawn from each
band of Jev's probability it said "yes" to:

| Jev from | 0 | 0.05 | 0.15 | 0.3 | 0.5 | 0.65 | 0.8 |
|---|---|---|---|---|---|---|---|
| read | 195 | 336 | 117 | 37 | 16 | 13 | 3 |
| "yes" | 1 | 4 | 8 | 4 | 5 | 6 | 3 |

The app's rates of its mistakes come from three lists: the stored measurement above, against its strong
model; 62 posts of the question measured here (the 60 below and two more that the judge read under 0.05);
and 100 posts of one selection's criteria, the last two against the judge. The three differ by no
more than chance would explain, so how far the rate may lie from their mean is assumed and not measured.
With the list of the question measured here left out of the rates, every row held in at least 98 of 100
checks without the band and no check said "fits" wrongly; with the band five rows held in under 85 of 100,
the lowest in 62.

### Beside the judge

60 posts, up to 15 from each of four bands, read by the judge without knowing what either model said. An
unsure one counts half.

| Jev's probability | Posts in the collection | Judge: yes / unsure | Jev (from 0.5) agrees | Second model agrees |
|---|---|---|---|---|
| 0.5 and up | 32 | 5 / 2 | 5 of 13 | 11 of 13 |
| 0.15 to 0.5 | 154 | 0 / 1 | 14 of 14 | 14 of 14 |
| 0.05 to 0.15 | 336 | 1 / 1 | 13 of 14 | 14 of 14 |
| under 0.05 | 4,974 | 0 / 0 | 15 of 15 | 15 of 15 |

Weighted by the size of the bands, the collection has 52 matching posts by the judge, 32 by Jev alone and
43 by the second model.

## What stays unknown

- How many of the unread posts under 0.05 matter.
- What a human would say. No human has judged any of these posts, and a human reading is what would help
  most.
- Whether another subject, language or collection behaves the same. This is one question on one
  collection, and one judge.
- What Jev, the second model and the judge all miss.

The paid requests of the measurement cost 0.09 USD. What the second model billed was 3.6 times its listed
price, which the app's limit of cost takes into account (it counts 3.4). The script is
`scripts/scope-check.ts`.
