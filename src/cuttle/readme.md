# Cuttle engine

[`engine.ts`](./engine.ts) is a standalone TypeScript module for a local two-player game. It exports `State`, `Action`, `Play`, `Phase`, and `Prompt` for your frontend. [`engine.js`](./engine.js) provides the same API in JavaScript.

## Start a match

```ts
import { createGame, getPrompt, reducer } from "./engine.ts";

const deck = Array.from({ length: 52 }, (_, card) => card);
let state = createGame(deck, 1, 42);

const draw = getPrompt(state).actions?.find(({ type }) => type === "draw");
if (draw) state = reducer(state, draw);
```

`createGame(deck, dealer = 1, randomSeed = 0)` expects each card ID from `0` to `51` exactly once, with the top card first. Players are `0` and `1`. The dealer gets six cards, and the other player gets five and goes first. For a new match, shuffle the deck in your app and generate an unsigned 32-bit seed. Reusing the same deck, dealer, seed, and actions reproduces the same game, including Four's random discards.

## Handle player input

Call `getPrompt(state)` after each move.

- Use `prompt.player` to decide who can act. During a counter chain, it can differ from `state.turn`.
- If the prompt has `actions`, present those choices and pass the chosen action directly to `reducer(state, action)`. Every action has `type` and `player`. A `play` action also has `play: { mode, card, target? }`, where `target` is a card ID when required.
- If the prompt has `selection`, ask the player to choose exactly `selection.count` distinct cards from `selection.cards`. For the hand limit, submit `{ type: "discard", player: prompt.player, cards: selectedCards }`.

The reducer returns a new state on success and throws on an illegal action. Render from the returned state and derive a fresh prompt from it.

## Wire up local play in React

Keep the match in `useReducer` in your top-level game component. Pass in the `deck` and `seed` you generated when starting the match.

```tsx
const [state, dispatch] = useReducer(
  reducer,
  { deck, seed },
  ({ deck, seed }) => createGame(deck, 1, seed),
);
const prompt = getPrompt(state);
```

Match a click or drop to an action in the current prompt before dispatching it. Use component state for the dragged card, animations, and the seat handoff. When `prompt.player` changes to the other seat, cover the hand and show a **Ready** screen before revealing the next hand. Use the same handoff during counters.

## Render the game

| What to show | Where to read it |
| --- | --- |
| Card rank and suit | Rank is `card % 13 + 1` (Ace through King). Suit is `Math.floor(card / 13)` (clubs, diamonds, hearts, spades). |
| Hands, royals, deck count, and scrap | `state.players[player].hand`, `state.players[player].royals`, `state.deck.length`, and `state.scrap`. |
| Point cards and their attached Jacks | `state.points`. Use `pointController(point)` to determine whose field a stack belongs to. |
| Score and win threshold | `score(state, player)` returns `{ points, goal }`. |
| Pending effect or revealed cards | In the `counter` phase, read `state.phase.effect` and `state.phase.counters`. In the `seven` phase, read `state.phase.cards`. |
| Result | When `state.phase.kind === "finished"`, `state.phase.winner` is `0` or `1`, or `null` for a draw. |

## Run the tests

From this directory, install the dev dependencies with `npm ci`, then run `npm test` for both Vitest suites. Run `npm test -- engine.test.ts` for the [TypeScript suite](./engine.test.ts) alone.
