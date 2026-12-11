# Cuttle engine

[`engine.ts`](./engine.ts) is a standalone TypeScript module for a two-player game with no UI or I/O. It exports `State`, `Action`, `Play`, `Phase`, `Prompt`, and `View` for your frontend. It works the same for a local React app and for a server that renders HTML.

## Start a match

```ts
import { createGame, getPrompt, reducer } from "./engine.ts"

const deck = Array.from({ length: 52 }, (_, card) => card)
let state = createGame(deck, 1, 42)

const draw = getPrompt(state).actions.find(({ type }) => type === "draw")
if (draw) state = reducer(state, draw)
```

`createGame(deck, dealer = 1, randomSeed = 0)` expects each card ID from `0` to `51` exactly once, with the top card first. Players are `0` and `1`. The dealer gets six cards, and the other player gets five and goes first. For a new match, shuffle the deck in your app and generate an unsigned 32-bit seed. Reusing the same deck, dealer, seed, and actions reproduces the same game, including Four's random discards.

## Handle player input

Call `getPrompt(state)` after each move.

- Use `prompt.player` to decide who can act. During a counter chain, it can differ from `state.turn`.
- Present the choices in `prompt.actions` and pass the chosen action directly to `reducer(state, action)`. Every action has `type` and `player`. A `play` action also has `play: { mode, card, target? }`, where `target` is a card ID when required.
- A finished match returns `{ player: null, actions: [] }`.

The reducer returns a new state on success and throws on an illegal action. Render from the returned state and derive a fresh prompt from it. Players can keep drawing past eight cards.

## Wire up local play in React

Keep the match in `useReducer` in your top-level game component. Pass in the `deck` and `seed` you generated when starting the match.

```tsx
const [state, dispatch] = useReducer(reducer, { deck, seed }, ({ deck, seed }) => createGame(deck, 1, seed))
const prompt = getPrompt(state)
```

Match a click or drop to an action in the current prompt before dispatching it. Use component state for the dragged card, animations, and the seat handoff. When `prompt.player` changes to the other seat, cover the hand and show a **Ready** screen before revealing the next hand. Use the same handoff during counters.

## Render on a server (htmx)

[`web/`](../web) is a working example of this: a Hono server that renders plain HTML forms.

`State` contains every hand, the deck order, and the random seed, so never send it to a player. Keep it on the server and render from `getView(state, viewer)`, which returns what that player may see:

- `players[n].hand` is the cards in that hand, or `null` when hidden. You always see your own hand. You also see your opponent's hand while you control an Eight played as a Royal (Glasses).
- `players[n].handSize`, `deckSize`, `scrap`, `points`, `phase`, and `turn` are public. Cards revealed by a Seven or used in a counter chain are in `phase`.
- The deck order and random seed are never included. The view is a copy, so changing it does not affect the state.

A request handler per player action looks like this:

```ts
const view = getView(state, seat)
const prompt = getPrompt(state)
const actions = prompt.player === seat ? prompt.actions : []
// Render each action as a button that posts its index, for example hx-post="/match/42/act" hx-vals='{"index": 3}'.
```

On the POST, call `getPrompt(state)` again, check that `prompt.player` is the player's seat, take `prompt.actions[index]`, and pass it to `reducer`. Never accept an action object from the client, since the `player` field in an action is not authentication. Store the returned state and render a fresh view. Because the prompt can change between render and click, keep a version number next to the stored state, send it with each request, and reject mismatches.

## Render the game

| What to show                         | Where to read it                                                                                                                                         |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Card rank and suit                   | Rank is `card % 13 + 1` (Ace through King). Suit is `Math.floor(card / 13)` (clubs, diamonds, hearts, spades).                                           |
| Hands, royals, deck count, and scrap | `state.players[player].hand`, `state.players[player].royals`, `state.deck.length`, and `state.scrap`. For a player-facing client, use `getView` instead. |
| Point cards and their attached Jacks | `state.points`. Use `pointController(point)` to determine whose field a stack belongs to.                                                                |
| Score and win threshold              | `score(state, player)` returns `{ points, goal }`.                                                                                                       |
| Pending effect or revealed cards     | In the `counter` phase, read `state.phase.effect` and `state.phase.counters`. In the `seven` phase, read `state.phase.cards`.                            |
| Result                               | When `state.phase.kind === "finished"`, `state.phase.winner` is `0` or `1`, or `null` for a draw.                                                        |

## Run the tests

From the repository root, install dependencies with `bun install`, then run `bun test` for the [engine tests](./engine.test.ts), the [random-play fuzz test](./fuzz.test.ts), and the [web server tests](../web/app.test.ts).
