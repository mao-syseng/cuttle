/**
 * Headless two-player Cuttle, based on the Cuttle.Cards rules poster (2024).
 * A Card is an integer 0..51: suit * 13 + rank - 1.
 * Suits: clubs, diamonds, hearts, spades. Ranks: A=1 ... K=13.
 * Deck index 0 is the top. No dependencies or randomness in the engine.
 * Rules sources: https://www.cuttle.cards/img/cuttle_rules.pdf
 * and https://www.pagat.com/combat/cuttle.html (for general mechanics).
 * Rules choices where descriptions differ:
 * - 8-card draw cap; bounce/retrieve may put a hand above the cap.
 * - 5 defaults to discard-one-draw-three .
 * - 9 may bounce any in-play card; its next turn restriction includes counters.
 * - Own cards can be targeted; a Jack's controller is its individual player.
 * - Jacks steal enemy-controlled points (or their top Jack), not own points.
 * - A queen protects its controller's one-offs; two queens protect each other.
 * - A, 4, 5, 6 can resolve without effect if there is nothing to affect.
 * - Any completed resolution checks both players for victory; active player
 *   takes precedence in the unlikely event both qualify simultaneously.
 * - Three passes is the only automatic draw rule (no repetition adjudication).
 */
export type Player = 0 | 1;
export type Card = number;
export type Point = {
  card: Card;
  originalPlayer: Player;
  jacks: { card: Card; player: Player }[];
};
export type PlayerState = {
  hand: Card[];
  royals: Card[];
  // A bounced card is unavailable until this many of our turns have ended.
  frozen: { card: Card; until: number }[];
  turnsTaken: number;
};
export type Play =
  | { mode: "points" | "royal"; card: Card }
  | { mode: "scuttle" | "jack"; card: Card; target: Card }
  | { mode: "one-off"; card: Card; target?: Card };

export type Action =
  | { type: "draw" | "pass" | "accept"; player: Player }
  | { type: "play"; player: Player; play: Play }
  | { type: "counter"; player: Player; card: Card }
  | { type: "retrieve" | "scrap-revealed" | "discard-for-five"; player: Player; card: Card }
  | { type: "discard"; player: Player; cards: Card[] };

type Pending = { card: Card; target?: Card };
export type Phase =
  | { kind: "turn" }
  | { kind: "counter"; effect: Pending; counters: Card[] }
  | { kind: "retrieve"; effect: Card }
  | { kind: "discard"; effect: Card }
  | { kind: "five"; effect: Card }
  | { kind: "seven"; cards: Card[] }
  | { kind: "finished"; winner: Player | null };

export type State = {
  dealer: Player;
  turn: Player;
  players: [PlayerState, PlayerState];
  deck: Card[];
  scrap: Card[];
  points: Point[];
  consecutivePasses: number;
  phase: Phase;
};

export const other = (p: Player): Player => (p === 0 ? 1 : 0);
export const rank = (c: Card): number => (c % 13) + 1;
export const suit = (c: Card): number => Math.floor(c / 13);
export const fullDeck = (): Card[] => Array.from({ length: 52 }, (_, i) => i);
export const cardName = (c: Card): string =>
  ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"][rank(c) - 1] +
  ["♣", "♦", "♥", "♠"][suit(c)];

export function createGame(shuffledDeck: readonly Card[], dealer: Player = 1): State {
  if (
    shuffledDeck.length !== 52 ||
    new Set(shuffledDeck).size !== 52 ||
    shuffledDeck.some((c) => !Number.isInteger(c) || c < 0 || c > 51)
  )
    throw new Error("Expected a complete shuffled 52-card deck");
  if (dealer !== 0 && dealer !== 1) throw new Error("Invalid dealer");
  const deck = [...shuffledDeck];
  const empty = (): PlayerState => ({ hand: [], royals: [], frozen: [], turnsTaken: 0 });
  const players: State["players"] = [empty(), empty()];
  const turn = other(dealer);
  for (let i = 0; i < 5; i++) {
    players[turn].hand.push(deck.shift()!);
    players[dealer].hand.push(deck.shift()!);
  }
  players[dealer].hand.push(deck.shift()!);
  return {
    dealer,
    turn,
    players,
    deck,
    scrap: [],
    points: [],
    consecutivePasses: 0,
    phase: { kind: "turn" },
  };
}

export const controller = (p: Point): Player =>
  p.jacks.length ? p.jacks[p.jacks.length - 1].player : p.originalPlayer;
export const score = (s: State, p: Player): number =>
  s.points.filter((x) => controller(x) === p).reduce((sum, x) => sum + rank(x.card), 0);
export const goal = (s: State, p: Player): number =>
  [21, 14, 10, 5, 0][s.players[p].royals.filter((c) => rank(c) === 13).length];
export const canSeeHand = (s: State, viewer: Player, owner: Player): boolean =>
  viewer === owner || s.players[viewer].royals.some((c) => rank(c) === 8);
const queens = (s: State, p: Player): number =>
  s.players[p].royals.filter((c) => rank(c) === 12).length;
const usable = (s: State, p: Player, c: Card): boolean =>
  !s.players[p].frozen.some((f) => f.card === c && f.until > s.players[p].turnsTaken);

type Target = { card: Card; owner: Player; kind: "point" | "royal" | "jack"; point?: Point };
function targets(s: State): Target[] {
  const result: Target[] = [];
  for (const p of [0, 1] as const)
    for (const card of s.players[p].royals) result.push({ card, owner: p, kind: "royal" });
  for (const point of s.points) {
    result.push({ card: point.card, owner: controller(point), kind: "point", point });
    for (const j of point.jacks)
      result.push({ card: j.card, owner: j.player, kind: "jack", point });
  }
  return result;
}
const canTarget = (s: State, p: Player, t: Target): boolean =>
  p === t.owner || queens(s, t.owner) <= (t.kind === "royal" && rank(t.card) === 12 ? 1 : 0);

function playsFor(s: State, p: Player, card: Card): Play[] {
  const r = rank(card),
    out: Play[] = [],
    all = targets(s);
  if (r <= 10) {
    out.push({ mode: "points", card });
    for (const t of all)
      if (
        t.kind === "point" &&
        t.owner !== p &&
        (r > rank(t.card) || (r === rank(t.card) && suit(card) > suit(t.card)))
      )
        out.push({ mode: "scuttle", card, target: t.card });
  }
  if (r === 8 || r === 12 || r === 13) out.push({ mode: "royal", card });
  if (r === 11) {
    for (const t of all) {
      // Only a rival-controlled pile can be stolen. Its top Jack is an
      // equivalent target; buried Jacks are not valid theft targets.
      if (
        t.point &&
        controller(t.point) !== p &&
        canTarget(s, p, t) &&
        (t.kind === "point" ||
          (t.kind === "jack" && t.point.jacks[t.point.jacks.length - 1]?.card === t.card))
      )
        out.push({ mode: "jack", card, target: t.card });
    }
  }
  if (r === 2 || r === 9) {
    for (const t of all)
      if ((r === 9 || t.kind !== "point") && canTarget(s, p, t))
        out.push({ mode: "one-off", card, target: t.card });
  } else if (
    r === 1 ||
    r === 4 ||
    r === 5 ||
    r === 6 ||
    (r === 3 && s.scrap.length > 0) ||
    (r === 7 && (s.deck.length > 0 || (s.phase.kind === "seven" && s.phase.cards.length > 1)))
  ) {
    out.push({ mode: "one-off", card });
  }
  return out;
}

/** Whose input is required? This can differ from the active turn. */
export function actor(s: State): Player | null {
  switch (s.phase.kind) {
    case "finished":
      return null;
    case "counter":
      return s.phase.counters.length % 2 === 0 ? other(s.turn) : s.turn;
    case "discard":
      return other(s.turn);
    default:
      return s.turn;
  }
}

/** Every legal action for the next actor. Also useful for AI and validation. */
export function legalActions(s: State, p: Player | null = actor(s)): Action[] {
  if (p === null || p !== actor(s)) return [];
  const hand = s.players[p].hand,
    ph = s.phase;
  const playActions = (cards: Card[]): Action[] =>
    cards.flatMap((card) =>
      playsFor(s, p, card).map((play) => ({ type: "play" as const, player: p, play })),
    );
  switch (ph.kind) {
    case "turn": {
      const out = playActions(hand.filter((c) => usable(s, p, c)));
      if (s.deck.length && hand.length < 8) out.push({ type: "draw", player: p });
      if (!s.deck.length) out.push({ type: "pass", player: p });
      return out;
    }
    case "counter": {
      const out: Action[] = [{ type: "accept", player: p }];
      if (!queens(s, other(p)))
        for (const card of hand)
          if (rank(card) === 2 && usable(s, p, card))
            out.push({ type: "counter", player: p, card });
      return out;
    }
    case "retrieve":
      return s.scrap.map((card) => ({ type: "retrieve", player: p, card }));
    case "discard":
      if (hand.length < 2) return [{ type: "discard", player: p, cards: [...hand] }];
      return hand.flatMap((a, i) =>
        hand.slice(i + 1).map((b) => ({ type: "discard" as const, player: p, cards: [a, b] })),
      );
    case "five":
      return hand.map((card) => ({ type: "discard-for-five", player: p, card }));
    case "seven": {
      const out = playActions(ph.cards);
      return out.length
        ? out
        : ph.cards.map((card) => ({ type: "scrap-revealed", player: p, card }));
    }
    case "finished":
      return [];
  }
}

// Private mutation is confined to a fresh deep copy, never to the input.
const copy = (s: State): State => structuredClone(s);
function remove(cards: Card[], c: Card): void {
  const i = cards.indexOf(c);
  if (i < 0) throw new Error("Internal invariant: card not found");
  cards.splice(i, 1);
}
function removeHand(s: State, p: Player, card: Card): void {
  remove(s.players[p].hand, card);
  s.players[p].frozen = s.players[p].frozen.filter((f) => f.card !== card);
}
function draw(s: State, p: Player, n: number): void {
  const hand = s.players[p].hand;
  hand.push(...s.deck.splice(0, Math.min(n, s.deck.length, Math.max(0, 8 - hand.length))));
}
function scrapPoint(s: State, point: Point): void {
  s.scrap.push(point.card, ...point.jacks.map((j) => j.card));
  s.points.splice(s.points.indexOf(point), 1);
}
function detach(s: State, t: Target): void {
  if (t.kind === "royal") remove(s.players[t.owner].royals, t.card);
  else if (t.kind === "jack") {
    const point = t.point!;
    point.jacks = point.jacks.filter((j) => j.card !== t.card);
  } else {
    // When the base card leaves, all attached Jacks go to scrap.
    const point = t.point!;
    s.scrap.push(...point.jacks.map((j) => j.card));
    s.points.splice(s.points.indexOf(point), 1);
  }
}
function endTurn(s: State, passed = false): void {
  const p = s.turn;
  s.players[p].turnsTaken++;
  s.players[p].frozen = s.players[p].frozen.filter((f) => f.until > s.players[p].turnsTaken);
  s.consecutivePasses = passed ? s.consecutivePasses + 1 : 0;
  // Active player wins ties if an effect ever makes both players qualify.
  for (const player of [p, other(p)]) {
    if (score(s, player) >= goal(s, player)) {
      s.phase = { kind: "finished", winner: player };
      return;
    }
  }
  if (s.consecutivePasses >= 3) {
    s.phase = { kind: "finished", winner: null };
    return;
  }
  s.turn = other(p);
  s.phase = { kind: "turn" };
}
function completeEffect(s: State, card: Card): void {
  s.scrap.push(card);
  endTurn(s);
}
function resolve(s: State, effect: Pending): void {
  const p = s.turn,
    { card, target } = effect;
  switch (rank(card)) {
    case 1:
      for (const point of [...s.points]) scrapPoint(s, point);
      break;
    case 2: {
      const t = targets(s).find((t) => t.card === target)!;
      detach(s, t);
      s.scrap.push(t.card);
      break;
    }
    case 3:
      if (s.scrap.length) {
        s.phase = { kind: "retrieve", effect: card };
        return;
      }
      break;
    case 4:
      if (s.players[other(p)].hand.length) {
        s.phase = { kind: "discard", effect: card };
        return;
      }
      break;
    case 5:
      if (s.players[p].hand.length) {
        s.phase = { kind: "five", effect: card };
        return;
      }
      draw(s, p, 3);
      break;
    case 6:
      for (const player of s.players) {
        s.scrap.push(...player.royals);
        player.royals = [];
      }
      for (const point of s.points) {
        s.scrap.push(...point.jacks.map((j) => j.card));
        point.jacks = [];
      }
      break;
    case 7:
      // The unchosen card goes back to the top before the selected card acts.
      s.scrap.push(card);
      s.phase = { kind: "seven", cards: s.deck.splice(0, 2) };
      return;
    case 9: {
      const t = targets(s).find((t) => t.card === target)!;
      detach(s, t);
      const owner = s.players[t.owner];
      owner.hand.push(t.card);
      owner.frozen.push({ card: t.card, until: owner.turnsTaken + (t.owner === p ? 2 : 1) });
      break;
    }
    default:
      throw new Error("Invalid one-off");
  }
  completeEffect(s, card);
}
function playCard(s: State, p: Player, play: Play): void {
  if (s.phase.kind === "seven") {
    s.deck.unshift(...s.phase.cards.filter((c) => c !== play.card));
  } else removeHand(s, p, play.card);
  const card = play.card;
  switch (play.mode) {
    case "points":
      s.points.push({ card, originalPlayer: p, jacks: [] });
      break;
    case "royal":
      s.players[p].royals.push(card);
      break;
    case "scuttle":
      scrapPoint(
        s,
        s.points.find((x) => x.card === play.target)!,
      );
      s.scrap.push(card);
      break;
    case "jack": {
      const t = targets(s).find((t) => t.card === play.target)!;
      t.point!.jacks.push({ card, player: p });
      break;
    }
    case "one-off":
      s.phase = {
        kind: "counter",
        effect: { card, ...(play.target === undefined ? {} : { target: play.target }) },
        counters: [],
      };
      return;
  }
  endTurn(s);
}

// Canonical keys ignore object property order and discard selection order.
function actionKey(a: Action): string {
  const base = [a.type, a.player];
  switch (a.type) {
    case "play":
      return JSON.stringify([
        ...base,
        a.play.mode,
        a.play.card,
        "target" in a.play ? a.play.target : null,
      ]);
    case "counter":
    case "retrieve":
    case "discard-for-five":
    case "scrap-revealed":
      return JSON.stringify([...base, a.card]);
    case "discard":
      return JSON.stringify([...base, [...a.cards].sort((x, y) => x - y)]);
    default:
      return JSON.stringify(base);
  }
}

/** Invalid actions return the identical state. Valid actions return a new state. */
export function reducer(state: State, action: Action): State {
  const key = actionKey(action);
  if (!legalActions(state, action.player).some((a) => actionKey(a) === key)) return state;
  const s = copy(state),
    p = action.player,
    ph = s.phase;
  switch (action.type) {
    case "draw":
      draw(s, p, 1);
      endTurn(s);
      break;
    case "pass":
      endTurn(s, true);
      break;
    case "play":
      playCard(s, p, action.play);
      break;
    case "counter":
      if (ph.kind !== "counter") throw new Error("Unexpected counter");
      removeHand(s, p, action.card);
      ph.counters.push(action.card);
      break;
    case "accept":
      if (ph.kind !== "counter") throw new Error("Unexpected accept");
      s.scrap.push(...ph.counters);
      if (ph.counters.length % 2) completeEffect(s, ph.effect.card);
      else resolve(s, ph.effect);
      break;
    case "retrieve":
      if (ph.kind !== "retrieve") throw new Error("Unexpected retrieve");
      remove(s.scrap, action.card);
      s.players[p].hand.push(action.card);
      completeEffect(s, ph.effect);
      break;
    case "discard":
      if (ph.kind !== "discard") throw new Error("Unexpected discard");
      for (const card of [...action.cards].sort((a, b) => a - b)) {
        removeHand(s, p, card);
        s.scrap.push(card);
      }
      completeEffect(s, ph.effect);
      break;
    case "discard-for-five":
      if (ph.kind !== "five") throw new Error("Unexpected five");
      removeHand(s, p, action.card);
      s.scrap.push(action.card);
      draw(s, p, 3);
      completeEffect(s, ph.effect);
      break;
    case "scrap-revealed":
      if (ph.kind !== "seven") throw new Error("Unexpected seven");
      s.deck.unshift(...ph.cards.filter((c) => c !== action.card));
      s.scrap.push(action.card);
      endTurn(s);
      break;
  }
  return s;
}

/** Safe snapshot for a UI/client. Never send the authoritative State to opponents. */
export function viewFor(s: State, viewer: Player) {
  const { deck, players, ...publicState } = copy(s);
  return {
    ...publicState,
    deckCount: deck.length,
    players: players.map((player, i) => ({
      ...player,
      handCount: player.hand.length,
      hand: canSeeHand(s, viewer, i as Player) ? player.hand : null,
    })),
    actor: actor(s),
    scores: [score(s, 0), score(s, 1)],
    goals: [goal(s, 0), goal(s, 1)],
    legalActions: legalActions(s, viewer),
  };
}
