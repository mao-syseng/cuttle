import { test } from "node:test";
import assert from "node:assert/strict";
import {
  actor,
  cardName,
  createGame,
  fullDeck,
  goal,
  legalActions,
  reducer,
  score,
  viewFor,
} from "./cuttle.ts";
import type { Action, Card, Player, State, Play } from "./cuttle.ts";

const c = (r: number, suit = 0): Card => suit * 13 + r - 1;
function fixture(a: Card[], b: Card[], top: Card[] = []): State {
  const s = createGame(fullDeck());
  s.players[0].hand = a;
  s.players[1].hand = b;
  const used = new Set([...a, ...b, ...top]);
  s.deck = [...top, ...fullDeck().filter((x) => !used.has(x))];
  return s;
}
function step(s: State, a: Action): State {
  const before = JSON.stringify(s);
  const next = reducer(s, a);
  assert.notEqual(next, s, JSON.stringify(a));
  assert.equal(JSON.stringify(s), before, "input mutated");
  checkCards(next);
  return next;
}
const play = (s: State, p: Player, play: Play) => step(s, { type: "play", player: p, play });
const accept = (s: State) => step(s, { type: "accept", player: actor(s)! });
function checkCards(s: State) {
  const cards = [
    ...s.deck,
    ...s.scrap,
    ...s.players.flatMap((p) => [...p.hand, ...p.royals]),
    ...s.points.flatMap((p) => [p.card, ...p.jacks.map((j) => j.card)]),
  ];
  const ph = s.phase;
  if (ph.kind === "counter") cards.push(ph.effect.card, ...ph.counters);
  if (ph.kind === "seven") cards.push(...ph.cards);
  if (ph.kind === "retrieve" || ph.kind === "discard" || ph.kind === "five") cards.push(ph.effect);
  assert.deepEqual(
    cards.sort((a, b) => a - b),
    fullDeck(),
    "card conservation",
  );
}
test("setup, invalid actor, hidden information", () => {
  const s = createGame(fullDeck(), 0);
  assert.equal(s.turn, 1);
  assert.equal(s.players[0].hand.length, 6);
  assert.equal(s.players[1].hand.length, 5);
  assert.equal(s.deck.length, 41);
  assert.equal(reducer(s, { type: "draw", player: 0 }), s);
  assert.equal(viewFor(s, 1).players[0].hand, null);
  assert.equal("deck" in viewFor(s, 1), false);
});
test("counter chain with even and odd parity", () => {
  const initial = fixture([c(5), c(2, 1)], [c(2)]);
  const pending = play(initial, 0, { mode: "one-off", card: c(5) });
  const counter = step(pending, { type: "counter", player: 1, card: c(2) });
  const cancelled = accept(counter);
  assert.equal(cancelled.players[0].hand.length, 1);
  const double = step(counter, { type: "counter", player: 0, card: c(2, 1) });
  const resolved = accept(double);
  assert.equal(resolved.players[0].hand.length, 2);
  assert.equal(resolved.turn, 1);
});
test("queen shields targets and counter; scuttle ignores shield", () => {
  let s = fixture([c(12), c(8), c(5)], [c(11), c(2), c(9), c(10), c(12, 1)]);
  s = play(s, 0, { mode: "royal", card: c(12) });
  s = step(s, { type: "draw", player: 1 });
  s = play(s, 0, { mode: "points", card: c(8) });
  assert.equal(
    legalActions(s).some((a) => a.type === "play" && a.play.mode === "jack"),
    false,
  );
  assert.equal(
    legalActions(s).some((a) => a.type === "play" && a.play.mode === "scuttle"),
    true,
  );
  s = play(s, 1, { mode: "scuttle", card: c(10), target: c(8) });
  s = play(s, 0, { mode: "one-off", card: c(5) });
  assert.equal(
    legalActions(s).some((a) => a.type === "counter"),
    false,
  );
  accept(s);
});
test("Jack stack control, six restores original ownership", () => {
  let s = fixture([c(10), c(11, 1)], [c(11), c(6)]);
  s = play(s, 0, { mode: "points", card: c(10) });
  s = play(s, 1, { mode: "jack", card: c(11), target: c(10) });
  assert.equal(score(s, 1), 10);
  s = play(s, 0, { mode: "jack", card: c(11, 1), target: c(11) });
  assert.equal(score(s, 0), 10);
  s = accept(play(s, 1, { mode: "one-off", card: c(6) }));
  assert.equal(score(s, 0), 10);
  assert.equal(s.points[0].jacks.length, 0);
});
test("nine bounces and freezes through upcoming turn", () => {
  let s = fixture([c(10), c(3)], [c(9)]);
  s = play(s, 0, { mode: "points", card: c(10) });
  s = accept(play(s, 1, { mode: "one-off", card: c(9), target: c(10) }));
  assert.equal(s.players[0].hand.includes(c(10)), true);
  assert.equal(
    legalActions(s).some((a) => a.type === "play" && a.play.card === c(10)),
    false,
  );
  s = step(s, { type: "draw", player: 0 });
  s = step(s, { type: "draw", player: 1 });
  assert.equal(
    legalActions(s).some((a) => a.type === "play" && a.play.card === c(10)),
    true,
  );
});
test("seven chooses one and restores the other to top", () => {
  let s = fixture([c(7)], [], [c(7, 1), c(10)]);
  s = accept(play(s, 0, { mode: "one-off", card: c(7) }));
  s = play(s, 0, { mode: "points", card: c(10) });
  assert.equal(s.deck[0], c(7, 1));
  assert.equal(score(s, 0), 10);
  assert.equal(s.turn, 1);
});
test("four lets victim choose and three retrieves after counters", () => {
  let s = fixture([c(4), c(3)], [c(8), c(9), c(10)]);
  s = accept(play(s, 0, { mode: "one-off", card: c(4) }));
  s = step(s, { type: "discard", player: 1, cards: [c(10), c(8)] });
  assert.deepEqual(s.players[1].hand, [c(9)]);
  s = step(s, { type: "draw", player: 1 });
  s = accept(play(s, 0, { mode: "one-off", card: c(3) }));
  assert.equal(
    legalActions(s).some((a) => a.type === "retrieve" && a.card === c(3)),
    false,
  );
  s = step(s, { type: "retrieve", player: 0, card: c(10) });
  assert.equal(s.players[0].hand.includes(c(10)), true);
});
test("four kings wins and terminal actions are ignored", () => {
  let s = fixture([c(13), c(13, 1), c(13, 2), c(13, 3)], []);
  for (let i = 0; i < 4; i++) {
    s = play(s, 0, { mode: "royal", card: c(13, i) });
    if (i < 3) s = step(s, { type: "draw", player: 1 });
  }
  assert.equal(goal(s, 0), 0);
  assert.deepEqual(s.phase, { kind: "finished", winner: 0 });
  assert.equal(reducer(s, { type: "draw", player: 0 }), s);
});
test("three passes with empty deck draw the game", () => {
  let s = fixture([], []);
  s.scrap = s.deck;
  s.deck = [];
  for (let i = 0; i < 3; i++) s = step(s, { type: "pass", player: actor(s)! });
  assert.deepEqual(s.phase, { kind: "finished", winner: null });
});
test("seeded randomized legal games preserve cards and input", () => {
  let seed = 1234567;
  const random = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % n;
  };
  for (let i = 0; i < 250; i++) {
    const deck = fullDeck();
    for (let j = deck.length - 1; j > 0; j--) {
      const k = random(j + 1);
      [deck[j], deck[k]] = [deck[k], deck[j]];
    }
    let s = createGame(deck, (i % 2) as Player, {
      five: i % 2 ? "draw-two" : "discard-one-draw-three",
    });
    for (let turn = 0; turn < 500 && s.phase.kind !== "finished"; turn++) {
      const acts = legalActions(s);
      assert.ok(acts.length, "nonterminal state without action");
      s = step(s, acts[random(acts.length)]);
    }
  }
});
test("seven can play another seven with only two cards left", () => {
  let s = fixture([c(7)], [], [c(7, 1), c(10)]);
  s.scrap = s.deck.splice(2);
  s = accept(play(s, 0, { mode: "one-off", card: c(7) }));
  s = accept(play(s, 0, { mode: "one-off", card: c(7, 1) }));
  s = play(s, 0, { mode: "points", card: c(10) });
  assert.equal(score(s, 0), 10);
  assert.equal(s.deck.length, 0);
});
test("eight-card draw cap and glasses visibility", () => {
  let s = fixture([c(8), c(5), c(1), c(2), c(3), c(4), c(6), c(7)], [c(9)]);
  assert.equal(
    legalActions(s).some((a) => a.type === "draw"),
    false,
  );
  s = accept(play(s, 0, { mode: "one-off", card: c(5) }));
  assert.equal(s.players[0].hand.length, 8);
  s = step(s, { type: "draw", player: 1 });
  s = play(s, 0, { mode: "royal", card: c(8) });
  assert.deepEqual(viewFor(s, 0).players[1].hand, s.players[1].hand);
});
