# Adding a game

A game is a folder, `src/games/<id>/`, with a puzzle, a board to solve it on, its words and its tests. The rest of the page is the core's. This guide goes from the empty folder to the finished game, with Round Trip (`src/games/round-trip/`) as the example.

The contract is two short files, whose comments are its full text: [`src/lib/game.ts`](../src/lib/game.ts) for the model and [`src/ui/game.ts`](../src/ui/game.ts) for the board. Code shown here is copied from the repository, and `src/games/guide.test.ts` fails when it no longer is.

## What the core does

| The core (`src/lib/`, `src/ui/`) does | So a game never |
| --- | --- |
| the phases: building a first answer, polishing it, done | knows the phase; it is told when the board is `locked` |
| par: starts the engine on the same puzzle, checks its answer with the game's own scorer, keeps it hidden until the first try | calls the engine |
| undo, redo and start over, by button and by Ctrl+Z | keeps a history |
| the numbers: the player's, live; the gap to par; the clock; the result card, the streak, the text and the picture to share | shows a score |
| the boards: today's, the days before, free play in every size, a friend's link, the board on the home page | reads the address or the date |
| storage: a refresh brings back the board with its undo steps | stores anything |
| the reveal: the engine's earlier answers, one after another, up to its last | plays the replay |
| a device on which the engine does not start | has a special case for it |

## The way, in order

1. **The catalog entry** in `src/games/catalog.ts`: the id (it is also the address), title, pitch, textbook name, engine module and a series colour no other game has, with `status: 'soon'`.
2. **The model and its tests**, the generator first: a game is as good as its boards.
3. **The board**, then the line in `src/games/registry.ts`. From then on `npm run dev` serves the game at `/en/<id>/`, and the built site still does not.
4. **Par**, measured.
5. **The end-to-end test.**
6. **`status: 'live'`**, last. It builds the game's pages, opens its card on the home page and puts it among the games that take turns there.

| File in `src/games/<id>/` | What is in it |
| --- | --- |
| `model.ts` | the puzzle, the answer, the scorer, the moves, the engine's side; plain TypeScript, no React |
| `text.ts` | the words for the shell and for "About this problem" |
| `Board.tsx`, and its `.css` if it needs one | the board |
| `index.ts` | the game as the shell mounts it |
| `model.test.ts`, `engine.test.ts` | the game's own tests, and the contract on the real engine |

```ts src/games/round-trip/index.ts
const game: Game<RoundTripInstance, RoundTripAnswer, 'routing', RoundTripLevel> = {
  model,
  Board,
  aspect: 1,
  paint: paintBoard,
};

export default game;
```

## The model

`Instance` is the puzzle and `Answer` what the player has decided so far. Both are plain JSON (answers are stored) and never change: every move makes a new answer. An answer holds decisions only, and everything that follows from them is worked out: Round Trip's is the order of the stops, not the length or the legs.

```ts src/games/round-trip/model.ts
export const model: GameModel<RoundTripInstance, RoundTripAnswer, 'routing', RoundTripLevel> = {
  ...loopModel,
  id: 'round-trip',
  levels,
  dailyLevel: '18',
  generate,
  format,
  text,
};
```

The rest is the same for every game whose answer is a loop, so Round Trip shares it with Gangnam Run:

```ts src/lib/loop.ts
export const loopModel = {
  module: 'routing',
  emptyAnswer: () => ({ order: [] }),
  readAnswer,
  evaluate,
  better: 'lower',
  toProblem,
  toSolution: (_instance, answer): RoutingSolution => ({ routes: [[...answer.order]], unassigned: [] }),
  fromSolution: (_instance, solution): LoopAnswer => ({ order: [...(solution.routes[0] ?? [])] }),
  // The engine counts a distance as a cost: its soft score is minus the length of the loop.
  valueOf: (score) => (score.hard === 0 && score.medium === 0 ? 0 - score.soft : null),
  // Every stop is one decision, in the order of the loop.
  decisions: {
    count: (_instance, { order }) => order.length,
    first: (_instance, { order }, k) => ({ order: order.slice(0, k) }),
  },
} satisfies Partial<GameModel<Loop, LoopAnswer, 'routing'>>;
```

| Member | What it must guarantee |
| --- | --- |
| `id`, `module` | those of the catalog entry |
| `levels` | the sizes, smallest first. `id` stands in addresses and in storage: lowercase letters, digits, hyphens, and never changed once it shipped. `parSteps` and `parSeeds`: [see below](#choosing-the-par-step-limit). `free: false` keeps a size out of free play. A game adds fields of its own (`stops`, `spacing`) |
| `dailyLevel` | the `id` of the size of the daily board |
| `generate(seed, level)` | one seed is one puzzle, in every browser and for good |
| `emptyAnswer(instance)` | the answer before the first move: not complete, nothing broken |
| `readAnswer(instance, raw)` | an answer this board could have produced, unfinished ones included, or null. `raw` comes out of storage and may be anything. Never throws |
| `evaluate(instance, answer)` | the only scorer, for the player and for the engine alike. Exact integers. Never throws on an answer that `readAnswer` accepts |
| `better` | `'lower'` or `'higher'` |
| `format(value, lang)` | the number with its unit, as the page shows it |
| `toProblem(instance, keep?)` | the same puzzle for the engine. Its costs are the very integers that `evaluate` adds up. With `keep`: [see below](#optimize-from-here) |
| `toSolution(instance, answer)`, `fromSolution(instance, solution)` | a finished answer as the engine writes it, and back. `fromSolution` also gets the engine's answers on the way to par, which may be unfinished |
| `valueOf(score, instance)` | the game's number as the engine's score states it, or null when the score says that something is missing or broken. [docs/engine.md](engine.md) says what each module counts |
| `decisions` | optional: what ["Optimize from here"](#optimize-from-here) needs |
| `text` | [the words](#the-words) |

The contract test ([below](#unit-tests)) holds a model to this table on random boards and answers.

### The puzzle of a seed

Every random draw comes from `createRng(seed)` in `src/lib/rng.ts`, and whatever decides the puzzle is integer arithmetic: `rng.int(lo, hi)` includes both ends, and distances come from `isqrt` in `src/lib/geometry.ts`. No `Math.random`, no date, and no `Math.sin`, `Math.pow` or `Math.exp`, whose last digit is up to the browser.

Most random boards are dull, so a generator draws, measures and draws again. In Round Trip two plans come to mind, going to the nearest stop every time and going around the outline with the rest taken in on the way, and both have to miss:

```ts src/games/round-trip/model.ts
function generate(seed: string, level: RoundTripLevel): RoundTripInstance {
  let best: RoundTripInstance | null = null;
  let bestWorth = -1;
  for (let attempt = 0; attempt < LAYOUT_TRIES; attempt++) {
    const points = layout(createRng(`${seed}#${attempt}`), level);
    if (points === null) continue;
    const instance = instanceOf(points);
    const { nearest, outline } = waste(instance);
    if (nearest >= MIN_NEAREST && outline >= MIN_OUTLINE) return instance;
    const worth = Math.min(nearest / MIN_NEAREST, outline / MIN_OUTLINE);
    if (worth > bestWorth) {
      best = instance;
      bestWorth = worth;
    }
  }
  if (best) return best;
  // ...
}
```

Decide what to measure by playing, then check it on a few hundred seeds of every size: how far behind the best answer the obvious way to play ends, how often it ties, how many moves lie between the two. The obvious way should end clearly behind par and within sight of it. Look for a second obvious way: with the rule about the nearest stop alone, the outline was the shortest loop on 25 of 104 daily boards, and a careful player was done at first sight. The number of tries is fixed, and something is returned whatever happens. All of this runs on the visitor's device before the board can be shown: Round Trip's boards take less than a millisecond as a rule and 30 at worst (CPU time under Node).

**A puzzle that needs more than code.** `generate` is synchronous. A game whose boards are made of something that has to be downloaded gives `prepare()` in its `index.ts`; the page waits for it before the first board and says so when it fails. Gangnam Run loads its roads there ([road-map.md](road-map.md)). Such a game gets `download: true` in the catalog, which keeps it off the home page's board. Avoid it if you can: every other game shows its board at once.

**Pin the boards.** Once a generator has shipped, a seed makes the same puzzle for good; otherwise old links open other boards. A test holds it to that, with the values written out, because a snapshot can be updated without a look:

```ts src/games/round-trip/model.test.ts
const hashes = model.levels.map((level) => hash32(JSON.stringify(model.generate(`pin/${level.id}`, level))));
expect(model.levels.map((level) => level.id)).toEqual(['10', '18', '25', '40']);
expect(hashes).toEqual([1732219483, 2697462150, 2853482460, 3837363694]);
```

Write at least one board out in full as well, so that a failure shows what moved.

### Scoring an answer

`evaluate` is called after every move and is what the page believes:

| It returns | The page |
| --- | --- |
| `complete: false`, `valid: true` | shows `value` as a running number, or a dash when it is null, and `progress` under it ("7 of 18") |
| `complete: true`, `valid: true` | takes the first one as the first try: it is recorded, and the gap to par appears. Every later one is an edit. One that is as good as par ends the attempt |
| `valid: false` | shows a dash and the first of the `broken` rules, in red. Such an answer never counts |

The result is about the best answer of the attempt, not about the last one.

`complete` ends the blind first try, so it has to be something the player decides. Where every state is a possible answer, a bag with anything in it, say, the answer itself says that it is finished: a `closed: true` that a button sets, and that `fromSolution` always sets.

### The engine's side

The engine optimizes exactly the number the page shows, because `toProblem` gives it the same integers. The core does not take that on trust: a par whose `valueOf` differs from what `evaluate` says of the same answer is not shown at all. Two mistakes to look out for: a number that is rounded for the engine but not for the player, and a maximum turned into a minimum on one side only.

### Optimize from here

A model with `decisions` gets the button of that name: everything the player has decided stays, optimaru decides the rest, and the page shows the number and the board that come out. Once an answer is finished, a slider asks the same with only its first decisions kept, and a strip of bars shows what each of them cost.

- `count(instance, answer)` is the number of decisions in an answer. `first(instance, answer, k)` is the answer with the first k of them. The order is one that means something in the game: the stops as they are visited, the deliveries by the clock. No beginning of an answer that breaks no rule may break one.
- `toProblem(instance, keep)` is the puzzle with everything settled that is decided in `keep`: the module's problem with its field `fixed` ([docs/engine.md](engine.md)). The engine answers with the whole board, so nothing else in the model changes. With nothing decided in `keep`, it is the problem without it.
- `fromSolution(instance, solution, keep)` is told what stayed. An answer may carry an order that the engine knows nothing of, such as the things in the order they were packed: put the kept ones first then, as they were.
- `isOpen(instance, answer)`, optional, is for a game whose answers can count as complete with something left to decide, such as a truck that a box was taken off again. A complete answer that is open is filled up like an unfinished one. Without this function no complete answer is open.

```ts src/lib/loop.ts
// The loop begins with the stops that are decided already, in their order.
...(keep && keep.order.length > 0 && { fixed: [keep.order] }),
```

The board then gets `fill` and draws it in the place of the player's answer. The seeds and the step limit are par's, and so are the checks: `valueOf` and `evaluate` have to agree. Asking is help, and the result says so.

## Choosing the par step limit

Par is the engine's best answer from the seeds 0, 1, 2, … (`parSeeds` of them, by default one), each stopped after exactly `parSteps` steps. Steps and not seconds, because the answer is then the same on every device. The numbers are measured:

```sh
MEASURE_PAR=round-trip LEVEL=40 BOARDS=100 STEPS=5000,20000 SEEDS=1,3,5 npx vitest run src/games/measure-par.test.ts
```

It solves the boards under Node and writes a table to `.cache/par-round-trip-40.txt`: for each number of seeds and steps, on how many boards the answer was as good as the best that any of the runs found, how far behind it was elsewhere, at which step the last improvement came, and the time.

- **Compare with the truth where you can.** The best known answer is no proof. Where a size can be solved exactly (enumeration, dynamic programming, branch and bound), do that in the game's tests, as `src/games/round-trip/engine.test.ts` does for ten stops.
- **Take the smallest round numbers that get there on practically every board**, with a margin.
- **Stuck is not slow.** When the last improvement comes early and some boards still stay behind, more steps do not help and another seed does. At 40 stops, one seed was as good as the best known answer on 5 of 10 boards, with 5,000 steps as with 50,000.
- **Mind the time.** All solves of a daily par together stay below about a second of CPU time under Node. A phone may need four times as long, but runs up to four solves side by side, and nobody waits for them: par stays hidden until the first try anyway.
- **It may be beatable.** Where a better answer than par exists, somebody will find it, and the card then offers the engine a rematch with ten times the steps. That is fine on a few boards. On many it means that par is too weak.

## The board

The component draws `answer` and turns taps, drags and keys into new answers.

| Prop | What it is |
| --- | --- |
| `instance`, `answer`, `evaluation` | what to draw; `evaluation` is what `evaluate` says of the answer |
| `commit(next)` | puts a new answer on the board, as one undo step: once per finished gesture, never while a drag is under way. An answer equal to the one on the board changes nothing |
| `say(message)` | a short line in place of the hint, which a screen reader reads out: what just happened, or what the next tap will do. `commit` clears it, so `say` comes second. Null brings the hint back |
| `locked` | the attempt is over: draw, and take no moves |
| `rival` | the engine's answer once it is revealed, null before. During the replay it is one of its earlier answers after the other, and these may be unfinished |
| `show` | which of the two to draw then: `'both'`, `'mine'` or `'rival'` |
| `fill` | "Optimize from here": while it is there, draw `fill.answer` in the place of `answer`, what `fill.keep` holds in the player's colour and the rest in optimaru's. The board is `locked` and `rival` null meanwhile |
| `target` | the engine's number, from the moment the page shows it (after the first try), null before: for a board on which the number is a place, such as a finishing line in a chart |
| `lang` | the language of the page |

Round Trip's board is `src/ui/loopBoard.tsx`, which Gangnam Run uses too; each game's own `Board.tsx` gives it the words, the numbers and the ground. The only state a board has is what is in the player's hand, and that goes whenever the answer changes, because an undo may come at any moment:

```tsx src/ui/loopBoard.tsx
// Whatever was picked up belongs to the answer it was picked up in.
useEffect(() => {
  setLifted(null);
  setDrag(null);
}, [answer, locked]);
```

A move, from the tap to the sentence:

```tsx src/ui/loopBoard.tsx
const next = moveNextTo(instance, order, lifted, target.node);
setLifted(null);
commit({ order: next });
say(words.saidMove(changeText(words, lang, loopLength(instance, order), loopLength(instance, next))));
```

### Its box

`aspect` is the width of the box divided by its height, 1 unless the game says otherwise. `wideAspect` takes its place from 900 px on, where the board stands beside its numbers: a board with rows of a finger's height is taller than wide on a phone and need not be on a desktop. A square board is 358 px wide on a phone of 390 px and 610 px in a window of 1280 x 800. On such a phone the buttons under a square board end at 665 px, and its browser shows about 660 px of the page: a taller board pushes them out of sight.

The home page has a box of its own, which ignores both: from 306 x 248 px on a small phone to 469 x 492 px on a tablet. A board therefore fits itself into whatever box it gets, in units of the box or measured with a `ResizeObserver`, never in fixed pixels. What sticks out is cut off.

### Colours

`var(--gs-mine)` is the player's colour, the game's own from the catalog. `var(--go)` is optimaru's, and `var(--go-ink)` where it is text or carries text. Red (`--danger`) is a broken rule, amber (`--wait`) something that is not there yet, and neither means anything else. Colour never stands alone: a number, a letter, a shape or the style of a line says the same.

When `rival` arrives, the board has to show where the two answers differ. Round Trip draws the player's loop thin and faint and optimaru's over it; when they are the same loop, it is drawn once.

### Fingers, mouse and keyboard

- A target is 44 px, or the nearest one within 22 px takes the tap. Whole rows and cells are targets.
- `touch-action: manipulation` on the board: a tap acts at once, and a swipe scrolls the page. Only a thing that can be dragged holds the page still (`touch-action: none`). When the browser takes the pointer away (`pointercancel`), the drag is over and nothing has changed. Now and then a phone does not even say that much: a new first finger (`isPrimary`) then ends the press before it, or every later tap is taken for a second finger.
- Whatever a drag does, taps do too: tap the thing, tap where it goes. That is also how the keyboard does it.
- Everything that can be pressed is a `<button>` with a name that says what it is and what pressing it does: "Stop 7, not visited yet: visit it next". Many of them are one stop of the Tab key, with the arrow keys to move among them. Escape puts down what was picked up. When a move takes the focused button away, the focus goes to a neighbour. Ctrl+Z is the shell's.
- What changes takes 150 to 250 ms to do so, so that the eye can follow, and no time with `prefers-reduced-motion: reduce`.

### The route map

`src/ui/RouteMap.tsx` draws a field of points with routes and marks on it, and tells the game about taps and drags in the field's own units. A game describes a `RouteMapScene` (`src/ui/routeMapPaint.ts`) after every change.

| It does | It does not |
| --- | --- |
| fit the field into its box, in light and dark | pan or zoom |
| draw marks with a number: open, late, left out, dimmed, picked up, with a short note beside them | keep notes from overlapping |
| draw routes solid, ghosted or dashed, and move from one scene to the next by the routes' `id`, up to 300 nodes, as long as `nodes` is the same array | load map tiles; a game can hand it a ground of water, green and roads, and the shape of each leg (`ground`, `leg`) |
| find the nearest mark within 22 px, and the mark a drag is over | say which leg is under the pointer: `distanceToSegment2` in `src/lib/geometry.ts` helps with that |
| give up to 64 tappable marks to the keyboard and to screen readers | do so for more than 64, where it is for the pointer only |

A map of a thousand nodes and a hundred routes that changed ten times a second kept 60 frames a second in Chromium on a laptop. Set `still` on such a map.

### The picture

`paint(context, box, picture)` draws the finished board into the picture that the result card offers. The box is at most 476 px wide and 410 px high, and the board's ground is already in it. A canvas knows no CSS variables: the colours are in `picture.palette`, and the page's language, for a board with words on it, in `picture.lang`. A board that names the two sides writes `picture.who` over the player's: "Me", or "Together" where optimaru filled in a part of the answer. `picture.rival` is null when there was no engine. Without `paint` the picture shows the numbers alone.

## The words

`text.ts` holds them in English and Korean, side by side and saying the same; the board keeps its own at the top of `Board.tsx`.

- `build` is all the instruction there is: one sentence or two, on two lines of a phone (about 90 characters in English, 50 in Korean). If a gesture needs more, change the gesture.
- `polish` says how to improve a finished answer, in the same space.
- `measure` names the number: "Loop length".
- `about` is two to four paragraphs: where the problem occurs, why it is hard, what the engine does about it. The page adds the textbook name and the links to the engine.
- `next`, if there is one, is a sentence and a link to another page of the site, shown under the result and after `about`. Until the site has that page, nothing is shown. With a `query`, the link under the result can carry the board that was just finished.

The rules for both languages and for what may be claimed are in [AGENTS.md](../AGENTS.md): the engine's answer is "optimaru's answer", never "the optimum".

## Registry and catalog

```ts src/games/registry.ts
'round-trip': () => import('./round-trip'),
```

```ts src/games/catalog.ts
{
  id: 'round-trip',
  title: { en: 'Round Trip', ko: '한 바퀴' },
  // ...
  problem: { en: 'Travelling salesman problem', ko: '외판원 문제' },
  module: 'routing',
  series: 1,
  status: 'live',
},
```

`src/games/registry.test.ts` covers a new game without a line of its own.

## Unit tests

One call holds a model to the contract on the real engine: the levels and the words, one board per seed, answers through storage and back, the engine's score of random answers against `evaluate`, and a par that is the same every time. The game brings a way to make a random finished answer, values that `readAnswer` must refuse and, if it has `decisions`, a look of its own at whether an answer holds them:

```ts src/games/round-trip/engine.test.ts
testGameContract(model, {
  randomAnswer: (instance, rng) => ({
    order: rng.shuffle(Array.from({ length: instance.stops }, (_, i) => i + 1)),
  }),
  refused: (instance) => [
    { order: 'x' },
    { order: [0] },
    { order: [1, 1] },
    { order: [1.5] },
    { order: ['1'] },
    { order: [instance.stops + 1] },
  ],
  // The loop begins with the stops that were kept, in their order.
  holds: (_instance, answer, keep) => keep.order.every((stop, i) => answer.order[i] === stop),
});
```

Random answers have to reach every corner of the scorer: if a game has penalties, some of its answers need them. What only the game can know stays in its own tests: the pinned boards, a few answers scored by hand, every broken rule, the moves, and what the generator promises (a few hundred boards per size).

## The end-to-end test

`tests/e2e/<id>.spec.ts` plays the built site as a visitor does. `src/lib/testing/e2e.ts` has what every game needs: a `test` that knows which day it is and fails on any console error, the parts of the page by name (`openGame`), `press` and `drag` (a finger on the phone project, a mouse on the desktop one), `findMap` for a route map, and `parUnderNode`, the answer the page has to show.

```ts tests/e2e/round-trip.spec.ts
test('a tie ends the board by itself', async ({ page }) => {
  const { instance, level } = daily;
  const par = await parUnderNode(model, instance, level);
  const shell = await openGame(page, 'en/round-trip/');
  await visit(page, instance, par.answer.order);
  await expect(shell.headline).toHaveText('You tied optimaru.', { timeout: 30_000 });
```

Play at least a whole daily board (the first tap, the first try, the gap, a polishing move, the reveal, the card and its text), a free board by its link, and a board by keyboard alone.

```sh
npm run test:e2e -- tests/e2e/round-trip.spec.ts    # builds the site first
```

## Before it goes live

- A stranger knows what to do from the board and the hint, and the first tap does something visible.
- A first try takes 30 to 90 seconds, and polishing has something to find.
- The boards are measured and pinned, and par is measured. The numbers behind both stand beside the code.
- `testGameContract` passes, and so do the game's own tests.
- You have played it: with a finger at 390 x 844 and 360 x 740, with a mouse at 1280 x 800, and by keyboard alone; in light and dark, in English and Korean, with reduced motion; in the home page's box; in Chromium and WebKit; with the engine blocked.
- The reveal shows where the two answers differ, and the picture on the card is right.
- `npm run lint`, `npm run format:check`, `npm run check`, `npm test`, `npm run build` and `npm run test:e2e` pass.
- The table of games in `README.md` is right, and `status` is `'live'`.
