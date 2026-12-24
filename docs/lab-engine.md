# How the Lab runs the engine

One solve of the engine is not the best use of a minute on every benchmark set. `src/lab/drive/` decides how the time is spent, and nothing else does: the page asks for an answer within a time and hears of every better one. This page is about how that is done, what was measured, and what may be said about it. The engine modules themselves are in [engine.md](engine.md), the instances, rules and checker in [lab-data.md](lab-data.md).

```ts
import { driveEngine } from '@/lab/drive';

const run = driveEngine(
  { problem, timeLimitMs: 10_000, seed: 1 }, // problem: buildProblem(instance, rules)
  {
    onAnswer: ({ routes, distance, elapsedMs, phase }) => draw(routes), // every better answer, the first one included
    onProgress: ({ phase, steps, elapsedMs, aim }) => show(phase, aim), // about ten times a second
  }
);
stopButton.onclick = run.stop;
const { status, answer, steps, startRefused, error } = await run.result; // never rejects
```

`types.ts` documents every field. Every answer has been through the Lab's checker before the page hears of it, and is better than the one before by the rules of the set. `start` takes an answer to improve, such as a solution file the visitor dropped.

## Why not one solve

On XTW fewer routes come first, whatever the distance. The plain way to say that to the engine is a fixed cost per vehicle that outweighs any distance (`toEngineProblem` does it), and it does not work well: a route goes only when every one of its customers fits in somewhere else, on time, at every step of the way, and the search hardly ever gets there.

What works is to take a route away and to let vehicles be late while the engine looks for room. So a run is a chain of solves:

1. **Start.** The baseline's plan is handed over at once. Then an insertion heuristic (`insertion.ts`) makes a better one, in a twentieth of a second for a thousand customers, and the search begins there. A start that is given replaces both.
2. **Routes**, only where fewer routes count. The routes with the fewest customers are taken out of the best plan, and the engine looks for a plan with that many vehicles less. Lateness is counted but not forbidden (`lateUnitsPerLeftOut`), and the solve ends at its first plan with nobody late and nobody left out. That plan is the next best, and so on until the capacity allows no fewer routes, or the time for this part is over.
3. **Distance**, for the rest of the time: from the best plan, with no more vehicles than it has, a search that is made for shortening routes (`search: 'distance'`).

On Solomon and Gehring & Homberger, where distance alone counts, there is only the third part, with the vehicles the instance allows. The second one comes before it only when the first plan needs more vehicles than there are.

## The settings

They are the constants at the top of `drive.ts`, the two pull factors in `#firstPlan`, and what the routing module does with `search: 'distance'` (`configureForDistance` in `engine/src/routing.cpp`). "Extra" is routes above the best known, on average.

| Setting | Value | What it rests on |
| --- | --- | --- |
| First plan | insertion heuristic | On the 85 XTW instances outside the control group its plans have 3.4 extra routes, the baseline's 8.3. After a second of search from the one and from the other, 21 instances: 2.3 against 3.7 |
| How much a customer's way from the depot counts in it | 2 where routes count, 1 where distance does | The best of eight variants for each. At 1 its plans are shorter: 35 % above the best known on Solomon, the baseline's 51 % |
| Late time units that weigh as much as a customer left out | 600 | Six hard instances, 5 s: 1.0 extra. With 100 units 1.8, with every rule kept on the way 2.8 |
| Routes taken away at once | a tenth | It saves a start with far too many routes: from the baseline's plan for 1,000 customers, 7 extra after 10 s instead of 12. From the insertion heuristic's plan it makes no difference |
| One try | a quarter of the time left | A search that is stuck is better started again. XTW-n181 in 0.6 s: one long try missed the best-known number of routes with 3 of 8 seeds, tries that begin in turn where the last one stood and from the best plan without another route with none |
| Time for fewer routes | 60 %, or 40 % without success | 50 % was no better. Of 941 plans with fewer routes that turned up in these experiments, 13 had taken more than 40 % of the budget |
| Search for distance | more iterated local search, neighbours by time windows as well, no moves that only empty routes | 1.1 points of distance nearer to the best known after 5 s from the same plan, better in 10 of 12 pairs |

The first three and the last one matter. The others are insurance: on ten instances at ten seconds, one seed each, a run without any one of them ends within a tenth of a route of a run with it.

The control group are 15 XTW instances (n106, n153, n162, n195, n237, n256, n289, n344, n367, n449, n524, n548, n655, n819, n876) that no setting was tried on.

## Time, seeds and the same run again

- **The budget** starts when the module is loaded. The search for fewer routes may have 60 % of it, but ends earlier when it has found nothing for 40 %. As long as there is no answer at all it may have everything.
- **A run ends** when its time is up, never early: the engine cannot know that nothing better is left.
- **The seed** goes to the first solve, and every later solve takes the next number. How far a time limit lets a solve get depends on the device and on what else it is doing, so two runs with the same seed and time agree only as long as every solve ended by itself, at a plan it had found. A time-limited answer is labelled with its time.
- **`stepLimit`** limits the search steps of the whole run instead. With a time limit that does not bind, the same request then gives the same answers on every device. It is for tests.
- **One solve at a time.** `stop()` ends the run in the same moment: the solve is cancelled (`docs/engine.md` says what that means for its worker), nothing is started any more, and the page hears nothing after `result`.

## What can go wrong, and what then happens

| Case | What the run does |
| --- | --- |
| The given start breaks a rule, or misses somebody | It is left aside, the run starts as if there were none, and the outcome says `startRefused` |
| A customer whom not even a vehicle of their own can serve | Nothing to search for: `finished` with the answer `null` |
| The instance's numbers are beyond the engine's range | `error` with the `LabError` of `toEngineProblem`, before anything is loaded |
| Distances so large that lateness cannot be counted (a leg of about 150,000 units with 100 customers, 15,000 with 1,000) | The search for fewer routes keeps every rule on the way instead. It works, and finds less |
| The first plans need more vehicles than the instance has | The way down comes first and may take the whole budget. There is no answer until a plan fits |
| Thousands of customers and a second | The insertion heuristic may take half of the budget; if it is not done by then, the search starts from the baseline's plan |
| The module does not load, or the engine fails | `error`, with the best answer so far |
| The page's own callback throws | `error` with what it threw, and nothing is left running |
| The engine calls a plan sound and the Lab's checker does not | `error`. It has never happened; it would be a bug in the mapping |

## What was measured

All of this on 24 December 2026 with optimaru 0.20.0 in real browsers (Chromium 161, WebKit 27.2) on a laptop without a fan (arm64, 8 cores), with `measure.mjs` (below) and seed 1. The laptop was busy with other work, and a run got about half of the steps that the same time holds in a quiet hour: a visitor with a similar machine should see these answers or better ones. Best known is our snapshot of the same day.

### XTW: a run against one solve

The control group. The numbers are routes above the best known; "one solve" is `toEngineProblem` as it comes, from nothing.

| Instance | Best known | One solve, 1 s | A run, 1 s | One solve, 10 s | A run, 10 s |
| --- | --- | --- | --- | --- | --- |
| XTW-n106 | 6 | +1 | 0 | +1 | 0 |
| XTW-n153 | 10 | +2 | 0 | +1 | 0 |
| XTW-n162 | 10 | +3 | +2 | +3 | +2 |
| XTW-n195 | 21 | +5 | +2 | +4 | +2 |
| XTW-n237 | 13 | +3 | 0 | +1 | 0 |
| XTW-n256 | 19 | +2 | +2 | +2 | +1 |
| XTW-n289 | 7 | +5 | +2 | +4 | +1 |
| XTW-n344 | 15 | +5 | +3 | +4 | +2 |
| XTW-n367 | 27 | +3 | +1 | +3 | +1 |
| XTW-n449 | 23 | +6 | +5 | +4 | +4 |
| XTW-n524 | 23 | +12 | +6 | +9 | +4 |
| XTW-n548 | 68 | +5 | +1 | +3 | +1 |
| XTW-n655 | 29 | +12 | +8 | +11 | +5 |
| XTW-n819 | 46 | no answer | +7 | +13 | +3 |
| XTW-n876 | 44 | +2 | +1 | +2 | +1 |

| On average | One solve, 1 s | A run, 1 s | One solve, 10 s | A run, 10 s |
| --- | --- | --- | --- | --- |
| Routes above the best known | +4.7 | +2.7 | +4.3 | +1.8 |
| As many routes as the best known | 0 of 15 | 3 of 15 | 0 of 15 | 3 of 15 |
| Within two routes of it | 4 of 15 | 10 of 15 | 5 of 15 | 11 of 15 |

Where a run has as many routes as the best known, its distance is 6.7 % longer after a second and 2.8 % after ten. A distance is compared at equal numbers of routes only: with a route more it can be shorter than the best known (XTW-n195), and that is not better.

### Solomon and Gehring & Homberger: how close

Distance above the best known, Chromium.

| Instances | Time | Mean | Median | Worst | Equal to the best known |
| --- | --- | --- | --- | --- | --- |
| Solomon, all 56 (100 customers) | 1 s | 1.5 % | 1.3 % | 5.2 % | 16 |
| Solomon, all 56 | 10 s | 1.1 % | 0.5 % | 5.1 % | 23 |
| Gehring & Homberger, ten (200 to 1,000 customers) | 1 s | 9.9 % | 9.6 % | 19.8 % | 0 |
| The same ten | 10 s | 6.2 % | 6.6 % | 14.5 % | 1 |

The ten are two of each size: C1_2_5, R2_2_3, C2_4_2, RC1_4_7, R1_6_9, RC2_6_4, C2_8_6, R1_8_2, R2_10_8 and RC1_10_3. After ten seconds the two with 200 customers were 0 and 2.5 % above the best known, the two with 1,000 customers 5.3 and 14.5 %.

### Five instances in two browsers

| Instance | Customers | Best known | Chromium, 1 s | 10 s | 60 s | WebKit, 1 s | 10 s | 60 s |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| XTW-n101 | 100 | 9 routes, 14,427 | +1.3 % | +0.7 % | +0.2 % | +2.5 % | +0.7 % | +0.2 % |
| XTW-n401 | 400 | 34 routes, 82,970 | +6 routes | +3 routes | +3 routes | +6 routes | +4 routes | +2 routes |
| XTW-n916 | 915 | 19 routes, 47,035 | +2 routes | +1 route | +13.3 % | +2 routes | +1 route | +1 route |
| R101 | 100 | 1,637.7 | +0.9 % | equal | equal | +0.9 % | equal | equal |
| R1_4_1 | 400 | 10,305.8 | +6.4 % | +2.9 % | +2.2 % | +6.7 % | +3.1 % | +2.2 % |

On XTW a percentage is the distance above the best known where the answer has as many routes; otherwise the routes above it. In Chromium the page heard of the progress at least every fifth of a second. Neither browser logged an error.

## What the page may say

These sentences are true for the numbers above and change with them. They speak of our own runs and say so: a number that stands for the engine on the visitor's device comes from that device.

| Set | English | Korean |
| --- | --- | --- |
| XTW | The best-known XTW answers come from long computations. In ten seconds in a browser, optimaru usually ends within two routes of them: a sparring partner today, not the one to beat. | XTW에서 알려진 최선의 답은 오랜 계산으로 얻은 것입니다. 브라우저에서 optimaru를 10초 동안 실행하면 경로 수가 보통 그보다 두 개 이내로 많습니다. 아직은 넘어야 할 상대라기보다 연습 상대입니다. |
| Solomon | With 100 customers a second goes a long way. When we ran optimaru for one second on each of the 56 instances, its answers were 1.5% longer than the best known on average, and 16 of them equalled it. | 고객이 100명이면 1초로도 꽤 가까이 갑니다. 56개 인스턴스에서 optimaru를 1초씩 실행했을 때, 답의 거리는 알려진 최선의 답보다 평균 1.5% 길었고 16개는 그와 같았습니다. |
| Gehring & Homberger | With 200 to 1,000 customers ten seconds are not enough. When we ran optimaru that long on ten of these instances, its answers were 6% longer than the best known on average: 3% at most with 200 customers, up to 14% with 1,000. | 고객이 200~1,000명이면 10초로는 부족합니다. 인스턴스 10개에서 optimaru를 10초씩 실행했을 때, 답의 거리는 알려진 최선의 답보다 평균 6% 길었습니다. 고객이 200명일 때는 3% 이내였고, 1,000명일 때는 14%까지 벌어졌습니다. |

And what it may not say:

- **Not that the engine reaches, or comes close to, the best known on XTW in general.** Three answers in fifteen had as many routes, and they were longer.
- **Not one number for routes and distance together.** An answer with a route more may be shorter than the best known. That is not better.
- **Not "optimal", and not "a record".** [lab-data.md](lab-data.md) says how to speak of a better answer.
- **No number without its time.**

## Measuring again

After another engine release, or a change to `drive.ts` or to `configureForDistance`, measure again, and correct this page and the sentences on the Lab's page. `src/lab/drive/measure.mjs` runs the program in a real browser, against a dev server, and prints every answer next to the best known. The instance files are not part of this repository; `src/lab/tools/corpus.mjs` fetches them.

```
npx astro dev
node src/lab/drive/measure.mjs http://127.0.0.1:4321 --inst XTW-n101,XTW-n401,R101 --ms 1000,10000 --one-solve
```

`--one-solve` sets the plain way beside it. A single run says little: another seed moves the answer by a route or by a percent. Compare two versions on the same instances and seeds, a dozen at least, and leave the control group for the end. On a busy machine compare the steps as well: they say how much of it each run got.
